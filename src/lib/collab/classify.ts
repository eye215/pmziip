/**
 * Customer collaboration classification (F53), rules "collab-rules-1".
 * Deterministic draft suggestions with the sentence that triggered them;
 * the user confirms or rejects. No AI, no guessing beyond the rules.
 */
export const COLLAB_VERSION = "collab-rules-1";
export const collabTypes = [
  "direct_request",
  "advisory_request",
  "pm_proposal",
  "proposal_accepted",
  "proposal_rejected",
  "positive_feedback",
  "complaint",
  "resolution",
  "new_feature",
  "followup_dev",
  "new_business",
  "decision",
] as const;
export type CollabType = (typeof collabTypes)[number];
export const collabLabels: Record<CollabType, string> = {
  direct_request: "고객사 직접 업무 요청",
  advisory_request: "기획 검토·자문 요청",
  pm_proposal: "PM 선제적 제안",
  proposal_accepted: "제안 수용·승인",
  proposal_rejected: "제안 반려",
  positive_feedback: "긍정적 평가·감사",
  complaint: "고객 불만·이슈",
  resolution: "문제 해결·대안 제시",
  new_feature: "신규 기능 요청",
  followup_dev: "후속 개발 요청",
  new_business: "신규 사업 영역 확대",
  decision: "주요 의사결정 참여",
};

const RULES: [CollabType, RegExp][] = [
  [
    "advisory_request",
    /(검토\s?(부탁|해\s?주|요청)|의견\s?(주시|부탁|을 여쭙)|어떻게\s?생각|자문|조언\s?(부탁|을 구)|봐\s?주실\s?수)/,
  ],
  [
    "direct_request",
    /(요청\s?드립니다|부탁\s?드립니다|해\s?주세요|해\s?주실\s?수|가능할까요|진행\s?부탁|요청합니다|해\s?주시기\s?바랍니다|please)/i,
  ],
  [
    "pm_proposal",
    /(제안\s?드립니다|제안합니다|제안\s?드려|하면\s?어떨까요|개선안|제안\s?사항|propose)/i,
  ],
  [
    "proposal_accepted",
    /(승인합니다|승인되었|채택|그대로\s?진행|진행하시죠|진행하겠습니다|좋은\s?제안|그렇게\s?하시죠|approved)/i,
  ],
  [
    "proposal_rejected",
    /(반려|보류하겠|어렵겠습니다|진행하지\s?않|불가합니다|채택되지|다음으로\s?미루|rejected)/i,
  ],
  [
    "positive_feedback",
    /(덕분에|정말\s?감사|큰\s?도움|만족스|훌륭|좋은\s?평가|칭찬|잘\s?됐|감동|great job)/i,
  ],
  [
    "complaint",
    /(불만|문제가\s?있|오류|안\s?돼|안\s?됩니다|지연|늦어|불편|장애|버그|컴플레인|issue)/i,
  ],
  [
    "resolution",
    /(해결했|해결되|조치\s?완료|수정\s?완료|대안으로|우회\s?방법|반영\s?완료|resolved|fixed)/i,
  ],
  [
    "new_feature",
    /(신규\s?기능|기능\s?추가|추가해\s?주|새로운\s?기능|기능\s?요청|feature request)/i,
  ],
  [
    "followup_dev",
    /(후속\s?(개발|작업)|추가\s?개발|2차\s?(개발|오픈)|고도화|확장\s?개발|다음\s?단계\s?개발)/,
  ],
  [
    "new_business",
    /(신규\s?사업|새로운\s?사업|사업\s?확대|신규\s?국가|추가\s?국가|다른\s?국가로|파트너십|계약\s?확대|확대\s?적용)/,
  ],
  [
    "decision",
    /(결정되었|결정했습니다|의사\s?결정|확정되었|확정했습니다|합의했|합의되었|회의에서\s?정)/,
  ],
];

export type Suggestion = {
  type: CollabType;
  evidence: string;
  matched: string;
};

/** Sentences of a message (quoted replies and signatures cut). */
export function sentences(text: string) {
  const body = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((l) => !l.trim().startsWith(">"))
    .join("\n")
    .split(/\n-{2,}\s*(original message|원본 메시지|forwarded|전달된)/i)[0];
  return body
    .split(/(?<=[.!?。？！])\s+|\n+/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 2);
}

/** Draft suggestions, one per type, with the first matching sentence. */
export function classify(title: string, body: string): Suggestion[] {
  const units = [title, ...sentences(body)].filter(Boolean);
  const out: Suggestion[] = [];
  for (const [type, re] of RULES) {
    for (const u of units) {
      const m = u.match(re);
      if (m) {
        out.push({ type, evidence: u.slice(0, 200), matched: m[0] });
        break;
      }
    }
  }
  return out;
}

/**
 * Work item key: the subject without reply/forward prefixes, tags and
 * spacing, so repeated mails and chats about one request group together.
 */
export function threadKey(title: string) {
  let t = title.normalize("NFC").trim();
  for (;;) {
    const next = t.replace(
      /^\s*((re|fw|fwd|회신|답장|전달|자동\s?회신)\s*(\[\d+\])?\s*[:：]\s*|\[[^\]]{0,40}\]\s*)/i,
      "",
    );
    if (next === t) break;
    t = next;
  }
  return t
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .trim()
    .slice(0, 120);
}
