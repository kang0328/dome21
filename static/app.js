const API = '/api';

let groups = [];
let popularLinks = [];

const $ = (id) => document.getElementById(id);

const modal = $('modal');
const modalTitle = $('modalTitle');
const modalBody = $('modalBody');
const modalClose = $('modalClose');

function openModal(title, bodyHtml, onConfirm) {
  modalTitle.textContent = title;
  modalBody.innerHTML = bodyHtml;
  modal.classList.add('show');
  if (onConfirm) {
    const confirmBtn = modalBody.querySelector('#modalConfirm');
    if (confirmBtn) {
      confirmBtn.onclick = onConfirm;
    }
  }
}

function closeModal() {
  modal.classList.remove('show');
}

modalClose.onclick = closeModal;
modal.onclick = (e) => {
  if (e.target === modal) closeModal();
};

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function normalizeUrl(url) {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return trimmed;
  }
  return 'https://' + trimmed;
}

function getFaviconUrl(url) {
  try {
    const u = new URL(url);
    return `https://www.google.com/s2/favicons?domain=${u.hostname}&sz=64`;
  } catch {
    return '';
  }
}

async function loadGroups() {
  try {
    const res = await fetch(`${API}/groups`);
    groups = await res.json();
    renderGroups();
  } catch (err) {
    console.error('Failed to load groups:', err);
  }
}

async function loadPopular() {
  try {
    const res = await fetch(`${API}/links/popular`);
    popularLinks = await res.json();
    renderPopular();
  } catch (err) {
    console.error('Failed to load popular links:', err);
  }
}

function renderPopular() {
  const container = $('popularList');
  if (popularLinks.length === 0) {
    container.innerHTML = '<div class="empty-state" style="padding: 10px;"><div class="empty-text">暂无热门链接，点击链接后会出现在这里</div></div>';
    return;
  }
  container.innerHTML = popularLinks.map(l => `
    <a href="${escapeHtml(l.url)}" target="_blank" rel="noopener" class="popular-item" data-id="${l.id}">
      <span class="pop-emoji">${escapeHtml(l.group_emoji)}</span>
      <span class="pop-name">${escapeHtml(l.name)}</span>
      <span class="pop-count">${l.click_count}</span>
    </a>
  `).join('');

  container.querySelectorAll('.popular-item').forEach(a => {
    a.onclick = (e) => {
      const id = a.dataset.id;
      const url = a.getAttribute('href');
      try {
        navigator.sendBeacon(`${API}/links/${id}/click`);
      } catch {}
      setTimeout(() => {
        loadPopular();
      }, 100);
    };
  });
}

function renderGroups() {
  const container = $('groupsList');
  const searchTerm = $('searchInput').value.toLowerCase().trim();

  if (groups.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="grid-column: 1/-1;">
        <div class="empty-icon">🚪</div>
        <div class="empty-text">还没有分组，点击右上角「新建分组」开始创建吧</div>
      </div>`;
    return;
  }

  container.innerHTML = groups.map(g => {
    const filteredLinks = searchTerm
      ? g.links.filter(l =>
          l.name.toLowerCase().includes(searchTerm) ||
          l.url.toLowerCase().includes(searchTerm) ||
          (l.description && l.description.toLowerCase().includes(searchTerm))
        )
      : g.links;

    if (searchTerm && filteredLinks.length === 0) return '';

    const linksHtml = filteredLinks.length === 0
      ? '<div class="empty-state" style="padding: 20px;"><div class="empty-text" style="color:#aaa;font-size:13px;">暂无链接</div></div>'
      : filteredLinks.map(l => renderLinkItem(l)).join('');

    return `
      <div class="group-card" data-group-id="${g.id}">
        <div class="group-header">
          <div class="group-title">
            <span class="group-emoji">${escapeHtml(g.emoji)}</span>
            <span>${escapeHtml(g.name)}</span>
          </div>
          <div class="group-actions">
            <button class="group-action-btn" data-action="add-link" data-id="${g.id}" title="添加链接">+</button>
            <button class="group-action-btn" data-action="delete-group" data-id="${g.id}" title="删除分组">🗑</button>
          </div>
        </div>
        <div class="links-list">
          ${linksHtml}
        </div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('[data-action="add-link"]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const groupId = parseInt(btn.dataset.id);
      showAddLinkModal(groupId);
    };
  });

  container.querySelectorAll('[data-action="delete-group"]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const groupId = parseInt(btn.dataset.id);
      if (confirm('确定删除该分组及其所有链接？')) {
        deleteGroup(groupId);
      }
    };
  });

  container.querySelectorAll('.link-item').forEach(item => {
    const linkId = parseInt(item.dataset.id);
    const link = findLink(linkId);
    if (!link) return;

    item.querySelector('.link-main').onclick = (e) => {
      try {
        navigator.sendBeacon(`${API}/links/${linkId}/click`);
      } catch {}
      setTimeout(() => {
        loadGroups();
        loadPopular();
      }, 100);
    };

    item.querySelector('[data-action="edit-link"]').onclick = (e) => {
      e.stopPropagation();
      showEditLinkModal(link);
    };

    item.querySelector('[data-action="delete-link"]').onclick = (e) => {
      e.stopPropagation();
      if (confirm('确定删除该链接？')) {
        deleteLink(linkId);
      }
    };
  });
}

function renderLinkItem(l) {
  const favicon = getFaviconUrl(l.url);
  return `
    <div class="link-item" data-id="${l.id}">
      <a class="link-main" href="${escapeHtml(l.url)}" target="_blank">
        <div class="link-icon">${favicon ? `<img src="${favicon}" alt="" onerror="this.style.display='none';this.parentElement.textContent='🔗';">` : '🔗'}</div>
        <div class="link-info">
          <div class="link-name">${escapeHtml(l.name)}</div>
          ${l.description ? `<div class="link-desc">${escapeHtml(l.description)}</div>` : ''}
        </div>
        ${l.click_count > 0 ? `<span class="link-click-count">${l.click_count}</span>` : ''}
      </a>
      <div class="link-actions">
        <button class="link-action-btn" data-action="edit-link" title="编辑">✏️</button>
        <button class="link-action-btn delete" data-action="delete-link" title="删除">🗑</button>
      </div>
    </div>
  `;
}

function findLink(linkId) {
  for (const g of groups) {
    const l = g.links.find(x => x.id === linkId);
    if (l) return l;
  }
  return null;
}

$('addGroupBtn').onclick = () => {
  const emojis = ['📁','📚','🎮','💼','🛒','📺','🎵','💻','📝','🔧','🎨','🌐','💡','📧','🎯','🚀','⭐','🏠','🔒','❤️'];
  const emojiHtml = emojis.map(e => `<span class="emoji-option" data-emoji="${e}">${e}</span>`).join('');

  openModal('新建分组', `
    <div class="form-group">
      <label>分组名称</label>
      <input type="text" id="groupName" placeholder="例如：工作工具">
    </div>
    <div class="form-group">
      <label>图标</label>
      <div class="emoji-picker">${emojiHtml}</div>
      <input type="hidden" id="groupEmoji" value="📁">
    </div>
    <div class="form-actions">
      <button class="btn btn-primary" id="modalConfirm">创建</button>
    </div>
  `, async () => {
    const name = $('groupName').value.trim();
    const emoji = $('groupEmoji').value;
    if (!name) { alert('请输入分组名称'); return; }

    try {
      await fetch(`${API}/groups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, emoji })
      });
      closeModal();
      loadGroups();
    } catch (err) {
      alert('创建失败: ' + err.message);
    }
  });

  modalBody.querySelectorAll('.emoji-option').forEach(opt => {
    opt.onclick = () => {
      modalBody.querySelectorAll('.emoji-option').forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      $('groupEmoji').value = opt.dataset.emoji;
    };
  });
};

function showAddLinkModal(groupId) {
  const group = groups.find(g => g.id === groupId);
  const groupOptions = groups.map(g =>
    `<option value="${g.id}" ${g.id === groupId ? 'selected' : ''}>${escapeHtml(g.emoji)} ${escapeHtml(g.name)}</option>`
  ).join('');

  openModal('添加链接', `
    <div class="form-group">
      <label>所属分组</label>
      <select id="linkGroupId">${groupOptions}</select>
    </div>
    <div class="form-group">
      <label>链接名称</label>
      <input type="text" id="linkName" placeholder="例如：GitHub">
    </div>
    <div class="form-group">
      <label>URL</label>
      <input type="text" id="linkUrl" placeholder="https://github.com">
    </div>
    <div class="form-group">
      <label>描述（可选）</label>
      <textarea id="linkDesc" placeholder="简短描述..."></textarea>
    </div>
    <div class="form-actions">
      <button class="btn btn-primary" id="modalConfirm">添加</button>
    </div>
  `, async () => {
    const gid = parseInt($('linkGroupId').value);
    const name = $('linkName').value.trim();
    const url = normalizeUrl($('linkUrl').value);
    const desc = $('linkDesc').value.trim();
    if (!gid || !name || !url) { alert('请填写完整信息'); return; }

    try {
      await fetch(`${API}/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ group_id: gid, name, url, description: desc })
      });
      closeModal();
      loadGroups();
    } catch (err) {
      alert('添加失败: ' + err.message);
    }
  });
}

function showEditLinkModal(link) {
  const groupOptions = groups.map(g =>
    `<option value="${g.id}" ${g.id === link.group_id ? 'selected' : ''}>${escapeHtml(g.emoji)} ${escapeHtml(g.name)}</option>`
  ).join('');

  openModal('编辑链接', `
    <div class="form-group">
      <label>所属分组</label>
      <select id="linkGroupId">${groupOptions}</select>
    </div>
    <div class="form-group">
      <label>链接名称</label>
      <input type="text" id="linkName" value="${escapeHtml(link.name)}">
    </div>
    <div class="form-group">
      <label>URL</label>
      <input type="text" id="linkUrl" value="${escapeHtml(link.url)}">
    </div>
    <div class="form-group">
      <label>描述（可选）</label>
      <textarea id="linkDesc">${escapeHtml(link.description || '')}</textarea>
    </div>
    <div class="form-actions">
      <button class="btn btn-primary" id="modalConfirm">保存</button>
    </div>
  `, async () => {
    const gid = parseInt($('linkGroupId').value);
    const name = $('linkName').value.trim();
    const url = normalizeUrl($('linkUrl').value);
    const desc = $('linkDesc').value.trim();
    if (!gid || !name || !url) { alert('请填写完整信息'); return; }

    try {
      await fetch(`${API}/links/${link.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ group_id: gid, name, url, description: desc })
      });
      closeModal();
      loadGroups();
    } catch (err) {
      alert('保存失败: ' + err.message);
    }
  });
}

async function deleteGroup(id) {
  try {
    await fetch(`${API}/groups/${id}`, { method: 'DELETE' });
    loadGroups();
  } catch (err) {
    alert('删除失败: ' + err.message);
  }
}

async function deleteLink(id) {
  try {
    await fetch(`${API}/links/${id}`, { method: 'DELETE' });
    loadGroups();
    loadPopular();
  } catch (err) {
    alert('删除失败: ' + err.message);
  }
}

$('searchInput').oninput = () => {
  renderGroups();
};

loadGroups();
loadPopular();