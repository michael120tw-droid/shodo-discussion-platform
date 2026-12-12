(function () {
  "use strict";

  // -------------------------------------------------------------------------
  // 狀態與本機識別碼
  // -------------------------------------------------------------------------
  const LS_CLIENT_ID = "shodo_board_client_id";
  const LS_PROFILE = "shodo_board_profile";
  const LS_CFG = "shodo_board_supabase_cfg";
  const LS_DEMO_POSTS = "shodo_board_demo_posts";
  const LS_DEMO_REPLIES = "shodo_board_demo_replies";
  const LS_DEMO_VOTES = "shodo_board_demo_votes";

  function getClientId() {
    let id = localStorage.getItem(LS_CLIENT_ID);
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : "cid_" + Math.random().toString(36).slice(2) + Date.now());
      localStorage.setItem(LS_CLIENT_ID, id);
    }
    return id;
  }

  function getRoomFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const r = (params.get("room") || "").trim();
    return r || (window.APP_CONFIG && window.APP_CONFIG.DEFAULT_ROOM) || "shodo-101";
  }

  const state = {
    clientId: getClientId(),
    roomCode: getRoomFromUrl(),
    profile: JSON.parse(localStorage.getItem(LS_PROFILE) || '{"name":"","className":""}'),
    teacherMode: false,
    supabase: null,
    realtimeChannel: null,
    isDemoMode: true,
    posts: [],
    repliesByPost: {},
    myVotes: new Set(),
    selectedPostId: null,
    activeCategory: "全部討論",
    searchQuery: "",
    pendingImageFile: null,
    existingImageUrl: null,
    activeLessonId: window.LESSONS_DATA[0].id
  };

  // -------------------------------------------------------------------------
  // DOM 參照與小工具
  // -------------------------------------------------------------------------
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function escHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function timeAgo(iso) {
    if (!iso) return "";
    const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (diff < 60) return "剛剛";
    if (diff < 3600) return `${Math.floor(diff / 60)} 分鐘前`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} 小時前`;
    return `${Math.floor(diff / 86400)} 天前`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
  }

  function openModal(id) {
    document.getElementById(id).classList.remove("hidden");
  }
  function closeModal(id) {
    document.getElementById(id).classList.add("hidden");
  }

  // -------------------------------------------------------------------------
  // Supabase 連線管理
  // -------------------------------------------------------------------------
  function getEffectiveConfig() {
    const saved = JSON.parse(localStorage.getItem(LS_CFG) || "null");
    const base = window.APP_CONFIG || {};
    return {
      url: (saved && saved.url) || base.SUPABASE_URL || "",
      key: (saved && saved.key) || base.SUPABASE_ANON_KEY || "",
      teacherPinHash: base.TEACHER_PIN_HASH || "",
      teacherPin: base.TEACHER_PIN || ""
    };
  }

  async function sha256Hex(text) {
    const data = new TextEncoder().encode(text);
    const hashBuf = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  async function initSupabase() {
    const cfg = getEffectiveConfig();
    if (state.realtimeChannel && state.supabase) {
      try { await state.supabase.removeChannel(state.realtimeChannel); } catch (_) {}
      state.realtimeChannel = null;
    }

    if (!cfg.url || !cfg.key || !window.supabase) {
      state.supabase = null;
      state.isDemoMode = true;
      $("#conn-dot").className = "dot dot-warn";
      $("#realtime-badge").textContent = "● 本機示範模式";
      $("#realtime-badge").classList.remove("live");
      $("#setup-banner").classList.remove("hidden");
      loadDemoData();
      return;
    }

    try {
      state.supabase = window.supabase.createClient(cfg.url, cfg.key);
      state.isDemoMode = false;
      $("#conn-dot").className = "dot dot-ok";
      $("#setup-banner").classList.add("hidden");
      await loadPostsFromSupabase();
      subscribeRealtime();
    } catch (err) {
      console.error(err);
      showToast("Supabase 初始化失敗，已切換為本機示範模式");
      state.isDemoMode = true;
      loadDemoData();
    }
  }

  // -------------------------------------------------------------------------
  // 資料載入（Supabase 與 本機示範）
  // -------------------------------------------------------------------------
  function loadDemoData() {
    const savedPosts = JSON.parse(localStorage.getItem(LS_DEMO_POSTS) || "null");
    if (!savedPosts) {
      const seedPosts = [
        {
          id: "demo-1",
          room_code: state.roomCode,
          title: "歡迎來到日本書道表演課堂討論版！",
          content: "大家可以在這裡發問筆法與道具問題、分享練習照片，或是討論各組的表演配樂與企劃！\n\n點擊右上角「📱 掃描加入」即可讓同學用手機掃 QR Code 加入同一間教室。",
          category: "企劃討論",
          author_name: "指導老師",
          author_class: "教師",
          client_id: "teacher-seed",
          is_pinned: true,
          is_locked: false,
          upvotes_count: 5,
          replies_count: 1,
          created_at: new Date(Date.now() - 3600 * 1000).toISOString()
        },
        {
          id: "demo-2",
          room_code: state.roomCode,
          title: "大筆寫字時總是很容易「筆躺平」怎麼辦？",
          content: "練習「懸腕法」的時候手腕會不小心往下壓，導致線條糊掉。請問學長姐都是怎麼練習立筆和用腰部帶動的？",
          category: "筆法道具",
          author_name: "林同學",
          author_class: "高二甲",
          client_id: "student-seed",
          is_pinned: false,
          is_locked: false,
          upvotes_count: 3,
          replies_count: 1,
          created_at: new Date(Date.now() - 1800 * 1000).toISOString()
        }
      ];
      const seedReplies = {
        "demo-1": [
          {
            id: "rep-1",
            post_id: "demo-1",
            content: "收到！我們第三組這週五準備先用舊報紙練習空氣書寫與對拍。",
            author_name: "陳同學",
            author_class: "高一乙",
            client_id: "student-seed-2",
            created_at: new Date(Date.now() - 1200 * 1000).toISOString()
          }
        ],
        "demo-2": [
          {
            id: "rep-2",
            post_id: "demo-2",
            content: "可以先不沾墨，用「清水＋舊報紙」練習站姿，雙腳與肩同寬、膝蓋微彎，移動腳步不要只靠手腕轉動！",
            author_name: "社長",
            author_class: "高二丙",
            client_id: "student-seed-3",
            created_at: new Date(Date.now() - 600 * 1000).toISOString()
          }
        ]
      };
      localStorage.setItem(LS_DEMO_POSTS, JSON.stringify(seedPosts));
      localStorage.setItem(LS_DEMO_REPLIES, JSON.stringify(seedReplies));
    }

    state.posts = JSON.parse(localStorage.getItem(LS_DEMO_POSTS) || "[]")
      .filter((p) => p.room_code === state.roomCode);
    state.repliesByPost = JSON.parse(localStorage.getItem(LS_DEMO_REPLIES) || "{}");
    state.myVotes = new Set(JSON.parse(localStorage.getItem(LS_DEMO_VOTES) || "[]"));

    if (!state.selectedPostId && state.posts.length > 0) {
      state.selectedPostId = state.posts[0].id;
    }
    renderPosts();
    renderDetail();
  }

  function saveDemoData() {
    localStorage.setItem(LS_DEMO_POSTS, JSON.stringify(state.posts));
    localStorage.setItem(LS_DEMO_REPLIES, JSON.stringify(state.repliesByPost));
    localStorage.setItem(LS_DEMO_VOTES, JSON.stringify(Array.from(state.myVotes)));
  }

  async function loadPostsFromSupabase() {
    const { data, error } = await state.supabase
      .from("posts")
      .select("*")
      .eq("room_code", state.roomCode)
      .order("is_pinned", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      console.error(error);
      showToast("讀取貼文失敗：" + error.message);
      return;
    }
    state.posts = data || [];

    const { data: voteRows } = await state.supabase
      .from("post_votes")
      .select("post_id")
      .eq("client_id", state.clientId);
    state.myVotes = new Set((voteRows || []).map((v) => v.post_id));

    if (state.posts.length > 0 && !state.posts.some((p) => p.id === state.selectedPostId)) {
      state.selectedPostId = state.posts[0].id;
    } else if (state.posts.length === 0) {
      state.selectedPostId = null;
    }

    renderPosts();
    if (state.selectedPostId) {
      await loadRepliesForPost(state.selectedPostId);
    } else {
      renderDetail();
    }
  }

  async function loadRepliesForPost(postId) {
    if (state.isDemoMode) {
      renderDetail();
      return;
    }
    const { data, error } = await state.supabase
      .from("replies")
      .select("*")
      .eq("post_id", postId)
      .order("created_at", { ascending: true });

    if (!error) {
      state.repliesByPost[postId] = data || [];
    }
    renderDetail();
  }

  function subscribeRealtime() {
    if (!state.supabase) return;
    state.realtimeChannel = state.supabase
      .channel("room-" + state.roomCode)
      .on("postgres_changes", { event: "*", schema: "public", table: "posts" }, () => {
        loadPostsFromSupabase();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "replies" }, (payload) => {
        const pid = (payload.new && payload.new.post_id) || (payload.old && payload.old.post_id);
        if (pid && pid === state.selectedPostId) {
          loadRepliesForPost(pid);
        }
        loadPostsFromSupabase();
      })
      .subscribe((status) => {
        const badge = $("#realtime-badge");
        if (status === "SUBSCRIBED") {
          badge.textContent = "● 即時同步中";
          badge.classList.add("live");
        } else {
          badge.textContent = "● 連線中...";
          badge.classList.remove("live");
        }
      });
  }

  // -------------------------------------------------------------------------
  // 渲染討論列表與詳情
  // -------------------------------------------------------------------------
  function getFilteredPosts() {
    const q = state.searchQuery.trim().toLowerCase();
    return [...state.posts]
      .sort((a, b) => {
        if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
        return new Date(b.created_at) - new Date(a.created_at);
      })
      .filter((p) => {
        if (state.activeCategory !== "全部討論" && p.category !== state.activeCategory) return false;
        if (!q) return true;
        return (
          p.title.toLowerCase().includes(q) ||
          p.content.toLowerCase().includes(q) ||
          p.author_name.toLowerCase().includes(q)
        );
      });
  }

  function renderPosts() {
    const list = $("#post-list");
    const items = getFilteredPosts();
    if (items.length === 0) {
      list.innerHTML = `<div class="empty-state">目前沒有符合條件的討論，點擊「+ 發表新貼文」當第一個發起人吧！</div>`;
      return;
    }

    list.innerHTML = items
      .map((p) => {
        const selected = p.id === state.selectedPostId ? "selected" : "";
        const pinHtml = p.is_pinned ? `<span class="pin-badge">📌 置頂</span>` : "";
        const lockHtml = p.is_locked ? `<span class="lock-badge">🔒 鎖定</span>` : "";
        const imgIcon = p.image_url ? `<span>🖼️</span>` : "";
        const author = p.author_class ? `${escHtml(p.author_name)}・${escHtml(p.author_class)}` : escHtml(p.author_name);
        return `
          <article class="post-card ${selected}" data-id="${escHtml(p.id)}">
            <div class="post-card-top">
              <div class="tag-group">
                <span class="cat-badge">${escHtml(p.category)}</span>
                ${pinHtml}${lockHtml}
              </div>
              ${imgIcon}
            </div>
            <h3 class="post-card-title">${escHtml(p.title)}</h3>
            <p class="post-card-preview">${escHtml(p.content)}</p>
            <div class="post-card-meta">
              <span>${author}・${timeAgo(p.created_at)}</span>
              <span class="stat-group">
                <span>💬 ${p.replies_count || 0}</span>
                <span>👍 ${p.upvotes_count || 0}</span>
              </span>
            </div>
          </article>
        `;
      })
      .join("");

    $$("#post-list .post-card").forEach((card) => {
      card.addEventListener("click", async () => {
        state.selectedPostId = card.dataset.id;
        renderPosts();
        await loadRepliesForPost(state.selectedPostId);
      });
    });
  }

  function renderDetail() {
    const box = $("#post-detail");
    const post = state.posts.find((p) => p.id === state.selectedPostId);
    if (!post) {
      box.innerHTML = `<div class="empty-state">請從左側選擇一則討論，或點擊右上角「+ 發表新貼文」開始交流。</div>`;
      return;
    }

    const canEdit = post.client_id === state.clientId || state.teacherMode;
    const voted = state.myVotes.has(post.id);
    const replies = state.repliesByPost[post.id] || [];
    const author = post.author_class ? `${escHtml(post.author_name)}・${escHtml(post.author_class)}` : escHtml(post.author_name);

    const teacherControls = state.teacherMode
      ? `
        <button class="btn btn-outline btn-sm" id="btn-toggle-pin">${post.is_pinned ? "取消置頂" : "📌 置頂"}</button>
        <button class="btn btn-outline btn-sm" id="btn-toggle-lock">${post.is_locked ? "🔓 解鎖" : "🔒 鎖定"}</button>
      `
      : "";

    const ownerControls = canEdit
      ? `
        <button class="btn btn-outline btn-sm" id="btn-edit-post">✏️ 編輯</button>
        <button class="btn btn-danger btn-sm" id="btn-delete-post">🗑️ 刪除</button>
      `
      : "";

    const imageHtml = post.image_url
      ? `<a href="${escHtml(post.image_url)}" target="_blank" rel="noopener"><img class="detail-image" src="${escHtml(post.image_url)}" alt="討論附件圖片" /></a>`
      : "";

    const repliesHtml =
      replies.length === 0
        ? `<p class="muted">目前尚無回覆，歡迎留下你的想法！</p>`
        : replies
            .map((r) => {
              const rAuthor = r.author_class ? `${escHtml(r.author_name)}・${escHtml(r.author_class)}` : escHtml(r.author_name);
              const rCanDel = r.client_id === state.clientId || state.teacherMode;
              return `
                <div class="reply-item">
                  <div class="reply-head">
                    <span class="reply-author">${rAuthor}</span>
                    <span>
                      ${timeAgo(r.created_at)}
                      ${rCanDel ? `<button class="btn btn-outline btn-sm btn-del-reply" data-reply-id="${escHtml(r.id)}" style="margin-left:6px;padding:1px 6px;">刪除</button>` : ""}
                    </span>
                  </div>
                  <div class="reply-content">${escHtml(r.content)}</div>
                </div>
              `;
            })
            .join("");

    const replyComposerHtml = post.is_locked
      ? `<div class="locked-notice">🔒 此討論串已由教師鎖定，暫時無法新增回覆。</div>`
      : `
        <form id="form-reply" class="reply-form">
          <textarea id="reply-input" rows="3" maxlength="2000" placeholder="寫下你的回覆或建議..." required></textarea>
          <div class="reply-form-foot">
            <span class="muted">將以「<strong>${escHtml(state.profile.name || "未命名同學")}</strong>」身分回覆</span>
            <button type="submit" class="btn btn-primary">送出回覆</button>
          </div>
        </form>
      `;

    box.innerHTML = `
      <div class="detail-header">
        <div>
          <div class="tag-group">
            <span class="cat-badge">${escHtml(post.category)}</span>
            ${post.is_pinned ? `<span class="pin-badge">📌 置頂</span>` : ""}
            ${post.is_locked ? `<span class="lock-badge">🔒 已鎖定</span>` : ""}
          </div>
          <h2 class="detail-title">${escHtml(post.title)}</h2>
          <div class="detail-meta">${author}・${timeAgo(post.created_at)}</div>
        </div>
        <div class="detail-actions">
          ${teacherControls}
          ${ownerControls}
          <button id="btn-upvote" class="upvote-btn ${voted ? "voted" : ""}">👍 ${post.upvotes_count || 0}</button>
        </div>
      </div>

      <div class="detail-body">${escHtml(post.content)}</div>
      ${imageHtml}

      <div class="replies-section">
        <h4>回覆 (${replies.length})</h4>
        <div class="reply-list">${repliesHtml}</div>
        ${replyComposerHtml}
      </div>
    `;

    // 綁定詳情按鈕事件
    $("#btn-upvote")?.addEventListener("click", () => toggleUpvote(post));
    $("#btn-edit-post")?.addEventListener("click", () => openEditPostModal(post));
    $("#btn-delete-post")?.addEventListener("click", () => deletePost(post));
    $("#btn-toggle-pin")?.addEventListener("click", () => togglePin(post));
    $("#btn-toggle-lock")?.addEventListener("click", () => toggleLock(post));

    $$(".btn-del-reply").forEach((btn) => {
      btn.addEventListener("click", () => deleteReply(post.id, btn.dataset.replyId));
    });

    $("#form-reply")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await submitReply(post.id);
    });
  }

  // -------------------------------------------------------------------------
  // CRUD：發表、編輯、刪除、回覆、按讚、教師控制
  // -------------------------------------------------------------------------
  async function uploadImageIfNeeded() {
    if (!state.pendingImageFile) return state.existingImageUrl || null;
    if (state.isDemoMode) {
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(state.pendingImageFile);
      });
    }
    const file = state.pendingImageFile;
    const ext = (file.name.split(".").pop() || "png").replace(/[^a-zA-Z0-9]/g, "");
    const path = `${state.roomCode}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
    const { error } = await state.supabase.storage.from("discussion-images").upload(path, file, { upsert: true });
    if (error) {
      throw new Error("圖片上傳失敗（請確認已執行 schema.sql 建立 discussion-images bucket）：" + error.message);
    }
    const { data } = state.supabase.storage.from("discussion-images").getPublicUrl(path);
    return data.publicUrl;
  }

  async function handlePostSubmit(e) {
    e.preventDefault();
    const editId = $("#post-edit-id").value.trim();
    const category = $("#post-category").value;
    const author_name = $("#post-author").value.trim();
    const author_class = $("#post-class").value.trim();
    const title = $("#post-title").value.trim();
    const content = $("#post-content").value.trim();

    if (!author_name || !title || !content) return;

    // 記住暱稱
    state.profile = { name: author_name, className: author_class };
    localStorage.setItem(LS_PROFILE, JSON.stringify(state.profile));
    renderProfileBadge();

    const submitBtn = $("#btn-submit-post");
    submitBtn.disabled = true;
    submitBtn.textContent = "處理中...";

    try {
      const image_url = await uploadImageIfNeeded();

      if (state.isDemoMode) {
        if (editId) {
          const target = state.posts.find((p) => p.id === editId);
          if (target) {
            Object.assign(target, { category, author_name, author_class, title, content, image_url });
          }
        } else {
          const newPost = {
            id: "demo-" + Date.now(),
            room_code: state.roomCode,
            title,
            content,
            category,
            author_name,
            author_class,
            client_id: state.clientId,
            image_url,
            is_pinned: false,
            is_locked: false,
            upvotes_count: 0,
            replies_count: 0,
            created_at: new Date().toISOString()
          };
          state.posts.unshift(newPost);
          state.selectedPostId = newPost.id;
        }
        saveDemoData();
        renderPosts();
        renderDetail();
      } else {
        if (editId) {
          const { error } = await state.supabase
            .from("posts")
            .update({ category, author_name, author_class, title, content, image_url, updated_at: new Date().toISOString() })
            .eq("id", editId);
          if (error) throw error;
        } else {
          const { data, error } = await state.supabase
            .from("posts")
            .insert({
              room_code: state.roomCode,
              category,
              author_name,
              author_class,
              title,
              content,
              image_url,
              client_id: state.clientId
            })
            .select()
            .single();
          if (error) throw error;
          state.selectedPostId = data.id;
        }
        await loadPostsFromSupabase();
      }

      closeModal("modal-post");
      showToast(editId ? "貼文已更新！" : "貼文發表成功！");
    } catch (err) {
      console.error(err);
      showToast("操作失敗：" + (err.message || err));
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "送出貼文";
    }
  }

  async function submitReply(postId) {
    const content = $("#reply-input").value.trim();
    if (!content) return;

    if (!state.profile.name) {
      showToast("請先設定您的顯示暱稱！");
      openProfileModal();
      return;
    }

    if (state.isDemoMode) {
      const arr = state.repliesByPost[postId] || [];
      arr.push({
        id: "rep-" + Date.now(),
        post_id: postId,
        content,
        author_name: state.profile.name,
        author_class: state.profile.className || "",
        client_id: state.clientId,
        created_at: new Date().toISOString()
      });
      state.repliesByPost[postId] = arr;
      const p = state.posts.find((x) => x.id === postId);
      if (p) p.replies_count = arr.length;
      saveDemoData();
      renderPosts();
      renderDetail();
      showToast("回覆已送出！");
      return;
    }

    const { error } = await state.supabase.from("replies").insert({
      post_id: postId,
      content,
      author_name: state.profile.name,
      author_class: state.profile.className || "",
      client_id: state.clientId
    });
    if (error) {
      showToast("回覆失敗：" + error.message);
      return;
    }
    await loadPostsFromSupabase();
    showToast("回覆已送出！");
  }

  async function deletePost(post) {
    if (!confirm(`確定要刪除「${post.title}」嗎？`)) return;
    if (state.isDemoMode) {
      state.posts = state.posts.filter((p) => p.id !== post.id);
      delete state.repliesByPost[post.id];
      state.selectedPostId = state.posts[0] ? state.posts[0].id : null;
      saveDemoData();
      renderPosts();
      renderDetail();
      showToast("已刪除貼文");
      return;
    }
    const { error } = await state.supabase.from("posts").delete().eq("id", post.id);
    if (error) return showToast("刪除失敗：" + error.message);
    state.selectedPostId = null;
    await loadPostsFromSupabase();
    showToast("已刪除貼文");
  }

  async function deleteReply(postId, replyId) {
    if (!confirm("確定要刪除這則回覆嗎？")) return;
    if (state.isDemoMode) {
      state.repliesByPost[postId] = (state.repliesByPost[postId] || []).filter((r) => r.id !== replyId);
      const p = state.posts.find((x) => x.id === postId);
      if (p) p.replies_count = state.repliesByPost[postId].length;
      saveDemoData();
      renderPosts();
      renderDetail();
      return;
    }
    const { error } = await state.supabase.from("replies").delete().eq("id", replyId);
    if (error) return showToast("刪除回覆失敗：" + error.message);
    await loadPostsFromSupabase();
  }

  async function toggleUpvote(post) {
    const already = state.myVotes.has(post.id);
    if (state.isDemoMode) {
      if (already) {
        state.myVotes.delete(post.id);
        post.upvotes_count = Math.max(0, (post.upvotes_count || 0) - 1);
      } else {
        state.myVotes.add(post.id);
        post.upvotes_count = (post.upvotes_count || 0) + 1;
      }
      saveDemoData();
      renderPosts();
      renderDetail();
      return;
    }

    if (already) {
      await state.supabase.from("post_votes").delete().eq("post_id", post.id).eq("client_id", state.clientId);
    } else {
      await state.supabase.from("post_votes").insert({ post_id: post.id, client_id: state.clientId });
    }
    await loadPostsFromSupabase();
  }

  async function togglePin(post) {
    const next = !post.is_pinned;
    if (state.isDemoMode) {
      post.is_pinned = next;
      saveDemoData();
      renderPosts();
      renderDetail();
      return;
    }
    const { error } = await state.supabase.from("posts").update({ is_pinned: next }).eq("id", post.id);
    if (error) return showToast("置頂操作失敗：" + error.message);
    await loadPostsFromSupabase();
  }

  async function toggleLock(post) {
    const next = !post.is_locked;
    if (state.isDemoMode) {
      post.is_locked = next;
      saveDemoData();
      renderPosts();
      renderDetail();
      return;
    }
    const { error } = await state.supabase.from("posts").update({ is_locked: next }).eq("id", post.id);
    if (error) return showToast("鎖定操作失敗：" + error.message);
    await loadPostsFromSupabase();
  }

  // -------------------------------------------------------------------------
  // Modals：發文、個人資料、QR Code 掃描加入
  // -------------------------------------------------------------------------
  function openNewPostModal(presetTitle = "", presetCategory = "問題發問") {
    $("#modal-post-title").textContent = "發表新貼文";
    $("#post-edit-id").value = "";
    $("#post-category").value = presetCategory;
    $("#post-author").value = state.profile.name || "";
    $("#post-class").value = state.profile.className || "";
    $("#post-title").value = presetTitle;
    $("#post-content").value = "";
    $("#post-image-file").value = "";
    state.pendingImageFile = null;
    state.existingImageUrl = null;
    $("#post-image-preview-wrap").classList.add("hidden");
    openModal("modal-post");
  }

  function openEditPostModal(post) {
    $("#modal-post-title").textContent = "編輯貼文";
    $("#post-edit-id").value = post.id;
    $("#post-category").value = post.category;
    $("#post-author").value = post.author_name;
    $("#post-class").value = post.author_class || "";
    $("#post-title").value = post.title;
    $("#post-content").value = post.content;
    $("#post-image-file").value = "";
    state.pendingImageFile = null;
    state.existingImageUrl = post.image_url || null;
    if (state.existingImageUrl) {
      $("#post-image-preview").src = state.existingImageUrl;
      $("#post-image-preview-wrap").classList.remove("hidden");
    } else {
      $("#post-image-preview-wrap").classList.add("hidden");
    }
    openModal("modal-post");
  }

  function openProfileModal() {
    $("#prof-name").value = state.profile.name || "";
    $("#prof-class").value = state.profile.className || "";
    openModal("modal-profile");
  }

  function renderProfileBadge() {
    const label = $("#profile-label");
    if (state.profile.name) {
      label.textContent = state.profile.className ? `${state.profile.name}・${state.profile.className}` : state.profile.name;
    } else {
      label.textContent = "設定暱稱";
    }
  }

  function buildJoinUrl(roomCode) {
    const u = new URL(window.location.href);
    u.searchParams.set("room", roomCode);
    return u.toString();
  }

  function renderQrCode(roomCode) {
    const url = buildJoinUrl(roomCode);
    $("#qr-room-input").value = roomCode;
    $("#qr-url-text").value = url;
    const box = $("#qr-canvas-box");
    box.innerHTML = "";
    if (window.QRCode) {
      new window.QRCode(box, {
        text: url,
        width: 210,
        height: 210,
        colorDark: "#1e1e1e",
        colorLight: "#ffffff",
        correctLevel: window.QRCode.CorrectLevel.M
      });
    } else {
      box.innerHTML = `<p class="muted">QR Code 套件載入中，請直接複製下方連結。</p>`;
    }
  }

  // -------------------------------------------------------------------------
  // 教材導覽 & 隨堂練習渲染
  // -------------------------------------------------------------------------
  function renderLessons() {
    const toc = $("#lesson-toc");
    const content = $("#lesson-content");
    toc.innerHTML = window.LESSONS_DATA
      .map((l) => `<button class="toc-btn ${l.id === state.activeLessonId ? "active" : ""}" data-lid="${l.id}">${escHtml(l.title)}</button>`)
      .join("");
    const active = window.LESSONS_DATA.find((l) => l.id === state.activeLessonId) || window.LESSONS_DATA[0];
    content.innerHTML = active.html;

    $$("#lesson-toc .toc-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeLessonId = btn.dataset.lid;
        renderLessons();
      });
    });
  }

  function renderQuiz() {
    const list = $("#quiz-list");
    list.innerHTML = window.QUIZ_DATA
      .map((q) => {
        let htmlPrompt = escHtml(q.prompt);
        q.answers.forEach((_, idx) => {
          htmlPrompt = htmlPrompt.replace(`【${idx}】`, `<input class="quiz-input" data-qid="${q.id}" data-bidx="${idx}" type="text" placeholder="請填入答案" />`);
        });
        return `
          <div class="quiz-item" id="quiz-item-${q.id}">
            <div><strong>${q.id}.</strong> ${htmlPrompt}</div>
            <div style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;">
              <div class="quiz-feedback" id="quiz-fb-${q.id}"></div>
              <button type="button" class="btn btn-outline btn-sm btn-ask-q" data-qid="${q.id}">💬 到討論版發問這題</button>
            </div>
          </div>
        `;
      })
      .join("");

    $$(".btn-ask-q").forEach((btn) => {
      btn.addEventListener("click", () => {
        const qid = btn.dataset.qid;
        // 切換到討論版並預填發問標題
        switchView("board");
        openNewPostModal(`【隨堂練習第 ${qid} 題提問】想請教這題的觀念`, "問題發問");
      });
    });
  }

  function checkQuiz() {
    let correctBlanks = 0;
    let totalBlanks = 0;

    window.QUIZ_DATA.forEach((q) => {
      let itemOk = true;
      const expectedList = [];
      q.answers.forEach((accepted, idx) => {
        totalBlanks++;
        const input = document.querySelector(`.quiz-input[data-qid="${q.id}"][data-bidx="${idx}"]`);
        const val = (input.value || "").trim().toLowerCase();
        const isMatch = accepted.some((ans) => ans.toLowerCase() === val);
        if (isMatch) {
          correctBlanks++;
          input.style.borderBottomColor = "#2b7a4b";
        } else {
          itemOk = false;
          input.style.borderBottomColor = "#b93b32";
        }
        expectedList.push(accepted[0]);
      });
      const fb = document.getElementById(`quiz-fb-${q.id}`);
      if (itemOk) {
        fb.textContent = "✅ 全對！";
        fb.className = "quiz-feedback ok";
      } else {
        fb.textContent = `❌ 參考答案：${expectedList.join("、")}`;
        fb.className = "quiz-feedback err";
      }
    });

    const banner = $("#quiz-score-banner");
    banner.textContent = `作答結果：共 ${totalBlanks} 格，答對 ${correctBlanks} 格（正確率 ${Math.round((correctBlanks / totalBlanks) * 100)}%）`;
    banner.classList.remove("hidden");
  }

  function switchView(viewName) {
    $$(".nav-pill").forEach((b) => b.classList.toggle("active", b.dataset.view === viewName));
    $$(".view-section").forEach((s) => s.classList.toggle("active", s.id === `view-${viewName}`));
  }

  // -------------------------------------------------------------------------
  // 事件綁定與初始化
  // -------------------------------------------------------------------------
  document.addEventListener("DOMContentLoaded", () => {
    $("#room-code-display").textContent = state.roomCode;
    renderProfileBadge();
    renderLessons();
    renderQuiz();

    // 導覽切換
    $$(".nav-pill").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    // 分類與搜尋
    $$(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        $$(".tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.activeCategory = btn.dataset.category;
        renderPosts();
      });
    });
    $("#search-input").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderPosts();
    });

    // Modal 關閉
    $$("[data-close]").forEach((el) => {
      el.addEventListener("click", () => closeModal(el.dataset.close));
    });

    // 按鈕事件
    $("#btn-new-post").addEventListener("click", () => openNewPostModal());
    $("#btn-profile").addEventListener("click", openProfileModal);

    $("#btn-qr").addEventListener("click", () => {
      renderQrCode(state.roomCode);
      openModal("modal-qr");
    });

    $("#btn-apply-room").addEventListener("click", async () => {
      const nextRoom = ($("#qr-room-input").value || "").trim() || "shodo-101";
      state.roomCode = nextRoom;
      $("#room-code-display").textContent = nextRoom;
      const newUrl = buildJoinUrl(nextRoom);
      window.history.replaceState({}, "", newUrl);
      renderQrCode(nextRoom);
      await initSupabase();
      showToast(`已切換至教室：${nextRoom}`);
    });

    $("#btn-copy-url").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText($("#qr-url-text").value);
        showToast("已複製加入連結！");
      } catch {
        $("#qr-url-text").select();
        document.execCommand("copy");
        showToast("已複製加入連結！");
      }
    });

    $("#btn-download-qr").addEventListener("click", () => {
      const canvas = $("#qr-canvas-box canvas");
      const img = $("#qr-canvas-box img");
      const dataUrl = canvas ? canvas.toDataURL("image/png") : (img ? img.src : null);
      if (!dataUrl) return showToast("尚未生成 QR Code");
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `shodo-room-${state.roomCode}.png`;
      a.click();
    });

    // 圖片選擇預覽
    $("#post-image-file").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      state.pendingImageFile = file;
      const reader = new FileReader();
      reader.onload = () => {
        $("#post-image-preview").src = reader.result;
        $("#post-image-preview-wrap").classList.remove("hidden");
      };
      reader.readAsDataURL(file);
    });

    $("#btn-remove-image").addEventListener("click", () => {
      state.pendingImageFile = null;
      state.existingImageUrl = null;
      $("#post-image-file").value = "";
      $("#post-image-preview-wrap").classList.add("hidden");
    });

    // 表單送出
    $("#form-post").addEventListener("submit", handlePostSubmit);

    $("#form-profile").addEventListener("submit", (e) => {
      e.preventDefault();
      state.profile = {
        name: $("#prof-name").value.trim(),
        className: $("#prof-class").value.trim()
      };
      localStorage.setItem(LS_PROFILE, JSON.stringify(state.profile));
      renderProfileBadge();
      renderDetail();
      closeModal("modal-profile");
      showToast("已更新顯示身分！");
    });

    // Supabase 設定彈窗
    const openCfg = () => {
      const cfg = getEffectiveConfig();
      $("#cfg-url").value = cfg.url;
      $("#cfg-key").value = cfg.key;
      openModal("modal-config");
    };
    $("#btn-config").addEventListener("click", openCfg);
    $("#btn-banner-config").addEventListener("click", openCfg);

    $("#form-config").addEventListener("submit", async (e) => {
      e.preventDefault();
      const url = $("#cfg-url").value.trim();
      const key = $("#cfg-key").value.trim();
      localStorage.setItem(LS_CFG, JSON.stringify({ url, key }));
      closeModal("modal-config");
      await initSupabase();
      showToast("已儲存 Supabase 連線設定！");
    });

    $("#btn-clear-config").addEventListener("click", async () => {
      localStorage.removeItem(LS_CFG);
      closeModal("modal-config");
      await initSupabase();
      showToast("已清除本機連線暫存");
    });

    // 教師模式
    $("#btn-teacher").addEventListener("click", () => {
      if (state.teacherMode) {
        state.teacherMode = false;
        $("#btn-teacher").classList.remove("active-teacher");
        $("#btn-teacher").textContent = "👩‍🏫 教師模式";
        renderDetail();
        showToast("已關閉教師模式");
      } else {
        $("#teacher-pin-input").value = "";
        openModal("modal-teacher");
      }
    });

    $("#form-teacher").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pin = $("#teacher-pin-input").value.trim();
      const cfg = getEffectiveConfig();
      let matched = false;
      if (cfg.teacherPinHash && window.crypto && crypto.subtle) {
        matched = (await sha256Hex(pin)) === cfg.teacherPinHash;
      } else if (cfg.teacherPin) {
        matched = pin === cfg.teacherPin;
      }
      if (matched) {
        state.teacherMode = true;
        $("#btn-teacher").classList.add("active-teacher");
        $("#btn-teacher").textContent = "👩‍🏫 教師模式 (已啟用)";
        closeModal("modal-teacher");
        renderDetail();
        showToast("已啟用教師管理模式");
      } else {
        showToast("教師密碼錯誤！");
      }
    });

    // 隨堂練習
    $("#btn-check-quiz").addEventListener("click", checkQuiz);
    $("#btn-reset-quiz").addEventListener("click", () => {
      $("#quiz-score-banner").classList.add("hidden");
      renderQuiz();
    });

    // 啟動連線
    initSupabase();
  });
})();
