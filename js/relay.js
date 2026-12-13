// 휴대폰 → 큰 화면 중계(ntfy.sh, HTTPS 443).
// 받기: EventSource(SSE, 서버가 보내는 실시간 알림) → 오류나 8초 무응답이면 3초마다 폴링(주기적으로 물어보기).
// visibilitychange·online·pageshow 때 다시 연결. 메시지 id로 중복 제거.
// 받는 값은 믿지 않고 검사한다: 닉네임 8자, 반응시간 숫자, 정해진 버튼 이름만.
// (brake-1s 작품의 relay.js를 이 작품에 맞게 고침)

const BASE = 'https://ntfy.sh/';
export const TOPIC_RE = /^runaway-[a-z0-9]{8}$/;
const BUTTON_IDS = ['cool', 'ignore', 'other', 'none'];
const OPEN_TIMEOUT_MS = 8000;
const POLL_MS = 3000;
const SSE_RETRY_MS = 30000;

/** 세션마다 새 주제 이름: 'runaway-' + 무작위 8자 */
export function newTopic() {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return 'runaway-' + Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

/** 휴대폰이 보낸 본문 검사. 이상하면 null */
export function parseResult(text) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const ms = Number(o.ms);
  if (!Number.isFinite(ms) || ms < 0 || ms > 60000) return null;
  if (!BUTTON_IDS.includes(o.button)) return null;
  const nick = typeof o.nick === 'string' ? o.nick.trim().slice(0, 8) : '';
  return { nick: nick || '익명', ms: Math.round(ms), button: o.button };
}

/**
 * @param {{topic:string, onResult:(r:object)=>void, onStatus:(s:'live'|'poll'|'off'|'connecting')=>void, log?:(m:string)=>void}} opts
 */
export function createRelay({ topic, onResult, onStatus, log = () => {} }) {
  const seen = new Set();
  let es = null;
  let openTimer = 0;
  let pollTimer = 0;
  let retryTimer = 0;
  let lastId = '';
  let status = '';

  const setStatus = (s) => { if (s !== status) { status = s; onStatus(s); log(`상태: ${s}`); } };

  function handle(msg) {
    if (!msg || msg.event !== 'message' || !msg.id || seen.has(msg.id)) return;
    seen.add(msg.id);
    lastId = msg.id;
    const r = parseResult(msg.message);
    if (r) onResult(r); else log('형식이 맞지 않는 메시지 무시');
  }

  // ---------- SSE ----------
  function startSse() {
    stopSse();
    if (typeof EventSource === 'undefined') { startPoll(); return; }
    setStatus('connecting');
    try {
      es = new EventSource(`${BASE}${topic}/sse`);
    } catch { startPoll(); return; }
    openTimer = setTimeout(() => { log('8초 무응답 → 폴링'); startPoll(); }, OPEN_TIMEOUT_MS);
    const onAny = (ev) => {
      clearTimeout(openTimer);
      stopPoll();
      setStatus('live');
      try { handle(JSON.parse(ev.data)); } catch { /* keepalive 등 */ }
    };
    es.addEventListener('open', () => { clearTimeout(openTimer); stopPoll(); setStatus('live'); });
    es.addEventListener('message', onAny);
    es.addEventListener('keepalive', onAny);
    es.onerror = () => {
      log('SSE 오류 → 폴링');
      startPoll();
    };
  }
  function stopSse() {
    clearTimeout(openTimer);
    if (es) { es.close(); es = null; }
  }

  // ---------- 폴링 ----------
  async function pollOnce() {
    const since = lastId || '30s';
    try {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 6000);
      const res = await fetch(`${BASE}${topic}/json?poll=1&since=${encodeURIComponent(since)}`, { signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(to);
      if (!res.ok) throw new Error(String(res.status));
      const text = await res.text();
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try { handle(JSON.parse(line)); } catch { /* 한 줄 무시 */ }
      }
      if (pollTimer) setStatus('poll'); // 한 번만 확인한 경우(SSE 연결 중)는 상태를 바꾸지 않는다
    } catch {
      if (pollTimer) setStatus('off');
    }
  }
  function startPoll() {
    stopSse();
    if (pollTimer) return;
    pollOnce();
    pollTimer = setInterval(pollOnce, POLL_MS);
    // 가끔 SSE로 돌아가 본다
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { stopPoll(); startSse(); }, SSE_RETRY_MS);
  }
  function stopPoll() {
    clearInterval(pollTimer); pollTimer = 0;
    clearTimeout(retryTimer);
  }

  // 화면이 다시 보이거나 인터넷이 돌아오면 다시 연결
  const reconnect = () => {
    if (document.visibilityState === 'hidden') return;
    log('다시 연결');
    stopPoll();
    startSse();
    pollOnce(); // 끊긴 동안 온 메시지 받기(중복은 id로 거른다)
  };
  document.addEventListener('visibilitychange', reconnect);
  window.addEventListener('online', reconnect);
  window.addEventListener('pageshow', reconnect);
  window.addEventListener('offline', () => setStatus('off'));

  return {
    topic,
    start: startSse,
    get status() { return status; },
  };
}
