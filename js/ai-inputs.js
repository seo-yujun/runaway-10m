// ai-inputs.js — 시뮬레이션 상태를 Claude 과제 입력(JSON)으로 바꾼다. 브라우저와 Node(예비 답변 생성·테스트)에서 같이 쓴다.
// 숫자는 모두 가정 모델(reactor.js)의 값이다. 입력에 그 사실을 함께 적어 보낸다.
import { K2C, PA2BAR } from './reactor.js';
import { sampleAt, clockText, ALARM_K, T2ON_K } from './sim.js';

const r1 = (x) => Math.round(x * 10) / 10;

// 냉각수 흐름 비율(0~1): 냉각 상실 전·비상 냉각 중이면 1, 냉각 상실이면 0 — 모델 가정
export function coolingFlow(s, t) {
  return t <= 0 || s.cooling === 'emergency' ? 1 : 0;
}

function coolingText(s, t) {
  if (t <= 0) return '정상';
  if (s.quenched) return '냉각 상실, 반응 중지제 투입';
  if (s.cooling === 'emergency') return '비상 냉각 중';
  return '냉각수 흐름 없음';
}

/** 경보문 과제 입력 */
export function alarmInput(run, t) {
  const s = sampleAt(run, t);
  const before = sampleAt(run, Math.max(-60, t - 60));
  return {
    time: clockText(t),
    tempC: r1(K2C(s.T)),
    pressureBar: r1(PA2BAR(s.P)),
    riseCPerMin: r1(K2C(s.T) - K2C(before.T)),
    cooling: coolingText(s, t),
    alarmLimitC: r1(K2C(ALARM_K)),
    secondReactionStartC: r1(K2C(T2ON_K)),
    notes: ['숫자는 교육용 가정 모델 값', '경보 기준 온도는 가정값', '2차 반응 시작 온도 약 199°C(390°F)는 CSB 보고서 25쪽'],
  };
}

/** 원인 분석 과제 입력: 냉각 상실 1분 전부터 지금까지 30초 간격 기록(최대 26줄) */
export function causeInput(run, t) {
  const end = Math.max(-30, Math.min(t, run.burst ? run.burstAt - 1 : t));
  const log = [];
  for (let x = -60; x <= end + 1e-6 && log.length < 26; x += 30) {
    const s = sampleAt(run, x);
    log.push({ time: clockText(x), tempC: r1(K2C(s.T)), pressureBar: r1(PA2BAR(s.P)), coolingFlow: coolingFlow(s, x) });
  }
  return { log, notes: ['교육용 가정 모델이 만든 기록', '냉각수 흐름은 0(없음)~1(정상) 비율'] };
}

/** 예비 답변 고르기: 경보문은 상태 단계로, 원인 분석은 냉각 흐름으로 */
export function alarmLevel(input) {
  if (input.tempC >= input.secondReactionStartC - 6 || input.riseCPerMin >= 3) return 'critical';
  const noFlow = input.cooling === '냉각수 흐름 없음';
  if (input.tempC >= input.alarmLimitC || (noFlow && input.riseCPerMin >= 0.5)) return 'warning';
  if (noFlow) return 'caution';
  return 'normal';
}
export function causeKind(input) {
  return input.log.some((r) => r.coolingFlow === 0) ? 'cooling_lost' : 'normal';
}

export function pickFallback(fb, task, input) {
  if (!fb) return null;
  if (task === 'alarm_message') return fb.alarm_message?.[alarmLevel(input)] ?? null;
  if (task === 'cause_analysis') return fb.cause_analysis?.[causeKind(input)] ?? null;
  if (task === 'material_info') return fb.material_info?.[input.material] ?? null;
  return null;
}
