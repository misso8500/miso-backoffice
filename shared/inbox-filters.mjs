// 고시 확인 자동 정리 규칙을 화면과 서버가 같은 말로 부르도록 모은 곳.

/** How a rule reads in lists and in a dismissed item's saved reason: 제목에 "(광고)" / 보낸 주소 "@x.kr". */
export const filterDescription = filter => `${filter.field === 'subject' ? '제목에' : '보낸 주소'} "${filter.pattern}"`;

/** The reason badge for an item a rule dismissed, built from the saved description (the rule itself may be gone). */
export const ruleBadge = description => `자동 · ${String(description ?? '').replace(/^제목에 /, '제목 ')}`;

const addressOf = sender => {
  const text = String(sender ?? '');
  return (/<([^<>\s]+@[^<>\s]+)>/.exec(text)?.[1] ?? /[^\s<>"',;]+@[^\s<>"',;]+/.exec(text)?.[0] ?? '').toLowerCase();
};

/** What the 앞으로도 자동 정리 choice starts with: for one item, (광고) from its subject or else a mail's @domain. */
export function suggestRule(items) {
  if (items.length === 1) {
    const [item] = items;
    if (String(item.subject ?? '').trim().startsWith('(광고)')) return { field: 'subject', pattern: '(광고)' };
    const address = item.kind === 'mail' ? addressOf(item.sender) : '';
    if (address.includes('@')) return { field: 'sender', pattern: address.slice(address.lastIndexOf('@')) };
  }
  return { field: 'subject', pattern: '' };
}
