// ai.js — 브라우저 쪽 Claude 도우미. 서버(/api/claude)에 묻고, 실패하면 예비 답변(fallback_ai.json)을 쓴다.
// 이 파일에는 키나 비밀값이 없다. 키는 서버만 가진다.
import { pickFallback } from './ai-inputs.js';

const CLIENT_TIMEOUT_MS = 15000; // 서버 쪽 12초 + 여유

// 예비 답변은 페이지를 열 때 미리 읽어 둔다(나중에 서버가 꺼져도 쓸 수 있게)
let fallback = null;
const fallbackReady = fetch('data/fallback_ai.json')
  .then((r) => r.json())
  .then((d) => { fallback = d; })
  .catch(() => { fallback = null; });

// 실패 이유를 쉬운 말로
export const REASON_TEXT = {
  no_key: '키가 없음',
  sdk_missing: 'Claude 프로그램(SDK)이 설치되지 않음',
  timeout: '응답이 늦음(12초 초과)',
  network: '인터넷 연결 안 됨',
  auth: '키가 맞지 않음',
  model_not_found: '모델 이름을 찾지 못함',
  rate_limit: '요청이 너무 많음',
  refusal: 'Claude가 답하지 않음',
  not_json: '답 형식이 틀림',
  bad_format: '답 형식이 틀림',
  busy: '다른 요청 처리 중',
  bad_input: '입력이 올바르지 않음',
  server: '서버에 연결 안 됨',
};

/**
 * 과제를 실행한다. 결과: { live:boolean, data, reason?, model? }
 * live=true면 Claude 실시간 답, false면 예비 답변.
 */
export async function ask(task, input) {
  let reason = 'server';
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CLIENT_TIMEOUT_MS);
    const res = await fetch('api/claude', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task, input }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    const out = await res.json();
    if (out.ok && out.data) return { live: true, data: out.data, model: out.model };
    reason = out.reason || 'server';
  } catch (e) {
    reason = e && e.name === 'AbortError' ? 'timeout' : 'server';
  }
  await fallbackReady;
  return { live: false, data: pickFallback(fallback, task, input), reason };
}
