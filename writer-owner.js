const OWNER_ID = 52678412;
const byId = id => document.getElementById(id);
const form = byId('owner-form');
const workspace = byId('workspace');
const entrance = byId('entrance');
const field = byId('owner-key');
const feedback = byId('access-status');
let sessionToken = '';

async function verifyOwner(token) {
  if (!token) throw Error('請輸入 GitHub 個人存取權杖。');
  let response;
  try {
    response = await fetch('https://api.github.com/user', {
      headers: {Accept:'application/vnd.github+json', Authorization:'Bearer ' + token},
      credentials:'omit', cache:'no-store', redirect:'error',
      signal:AbortSignal.timeout(15000)
    });
  } catch {
    throw Error('目前連不上 GitHub，請稍後再試。');
  }
  if (response.status === 401) throw Error('GitHub 無法驗證這組權杖，請檢查是否輸入正確或已到期。');
  if (!response.ok) throw Error('GitHub 暫時無法驗證身分，請稍後再試。');
  const user = await response.json();
  if (user.id !== OWNER_ID) throw Error('這個 GitHub 帳號沒有使用此寫作桌的權限。');
}

function lockScreen() {
  sessionToken = '';
  field.value = '';
  workspace.hidden = true;
  workspace.inert = true;
  workspace.replaceChildren();
  entrance.hidden = false;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = byId('unlock');
  if (submit.disabled) return;
  submit.disabled = true;
  const token = field.value.trim();
  field.value = '';
  feedback.textContent = '正在向 GitHub 確認身分…';
  try {
    await verifyOwner(token);
    sessionToken = token;
    workspace.replaceChildren(byId('writer-content').content.cloneNode(true));
    const writer = await import('./writer.js?v=touch-1');
    writer.startWriter({
      async publicationToken() {
        await verifyOwner(sessionToken);
        return sessionToken;
      },
      signOut() {
        lockScreen();
        location.reload();
      }
    });
    feedback.textContent = '';
    entrance.hidden = true;
    workspace.inert = false;
    workspace.hidden = false;
    if (matchMedia('(pointer: fine)').matches) byId('title').focus();
  } catch (error) {
    lockScreen();
    feedback.textContent = error.message || '無法開啟寫作桌，請重新整理後再試。';
    field.focus();
  } finally {
    submit.disabled = false;
  }
});

window.addEventListener('pagehide', lockScreen);
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
