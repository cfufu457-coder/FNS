/* FNS planner dates and local deadline recognition. No network/model download. */
(() => {
  'use strict';
  const MAX_ITEMS = 2048, MIN_YEAR = 2000, MAX_YEAR = 2199;
  const ID = /^[A-Za-z0-9_-]{1,128}$/u;
  const kinds = new Set(['deadline', 'alarm', 'timer']);
  const fail = () => { throw new Error('Invalid FNS planner data'); };
  const record = value => value && typeof value === 'object' && !Array.isArray(value);
  const pad = x => String(x).padStart(2, '0');
  const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const timeKey = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const labelText = v => [...String(v ?? '').slice(0, 512).replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim()].slice(0, 120).join('');
  const validId = v => typeof v === 'string' && ID.test(v);
  const validTime = v => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(v);
  function civil(y, m, d) {
    if (!Number.isInteger(y) || y < MIN_YEAR || y > MAX_YEAR || !Number.isInteger(m) ||
        m < 1 || m > 12 || !Number.isInteger(d) || d < 1 || d > 31) return null;
    const v = new Date(y, m - 1, d, 12);
    return v.getFullYear() === y && v.getMonth() + 1 === m && v.getDate() === d ? v : null;
  }
  function readDateUtc(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(s)) return null;
    const [y, m, d] = s.split('-').map(Number);
    if (y < MIN_YEAR || y > MAX_YEAR || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const utc = new Date(Date.UTC(y,m-1,d,12));
    return utc.getUTCFullYear() === y && utc.getUTCMonth() + 1 === m && utc.getUTCDate() === d ? utc : null;
  }
  function readDate(s) {
    const d = readDateUtc(s);
    return d ? civil(d.getUTCFullYear(), d.getUTCMonth()+1, d.getUTCDate()) : null;
  }
  function dueAt(key, time) {
    const d = readDate(key), input = time ?? '09:00';
    if (!d || !validTime(input)) return NaN;
    const [h, m] = input.split(':').map(Number);
    d.setHours(h, m, 0, 0);
    // Do not silently schedule an hour that does not exist in this time zone.
    return dateKey(d) === key && timeKey(d) === input ? +d : NaN;
  }
  function clean(raw, boards = []) {
    if (raw == null) return {items: []};
    if (!record(raw) || !Array.isArray(raw.items) || raw.items.length > MAX_ITEMS) fail();
    const known = new Map(boards.map(b => [b.id, new Set(b.notes.map(n => n.id))]));
    const seen = new Set();
    return {items: raw.items.map(v => {
      if (!record(v) || !validId(v.id) || seen.has(v.id) || !kinds.has(v.kind) ||
          !readDateUtc(v.date) || (v.time != null && !validTime(v.time)) ||
          (v.kind !== 'deadline' && !validTime(v.time)) ||
          !Number.isSafeInteger(v.dueAt) || v.dueAt < Date.UTC(MIN_YEAR - 1, 11, 31) ||
          v.dueAt >= Date.UTC(MAX_YEAR + 1, 0, 2) ||
          typeof v.label !== 'string' || !v.label.trim() || v.label.length > 240 ||
          [...v.label].length > 120 || typeof v.enabled !== 'boolean' || typeof v.done !== 'boolean' ||
          (v.boardId != null && !validId(v.boardId)) || (v.noteId != null && !validId(v.noteId))) fail();
      seen.add(v.id);
      const boardId = known.has(v.boardId) ? v.boardId : null;
      const noteId = boardId && known.get(boardId).has(v.noteId) ? v.noteId : null;
      const label = labelText(v.label);
      if (!label) fail();
      return {id:v.id, kind:v.kind, date:v.date, time:v.time ?? null, dueAt:v.dueAt,
        label, enabled:v.enabled, done:v.done, boardId, noteId};
    })};
  }

  const months = [
    'январ[ьяе]|янв\\.?|january|jan\\.?',
    'феврал[ьяе]|фев\\.?|february|feb\\.?',
    'март(?:а|е)?|мар\\.?|march|mar\\.?',
    'апрел[ьяе]|апр\\.?|april|apr\\.?',
    'ма[йяе]|may',
    'июн[ьяе]|июн\\.?|june|jun\\.?',
    'июл[ьяе]|июл\\.?|july|jul\\.?',
    'август(?:а|е)?|авг\\.?|august|aug\\.?',
    'сентябр[ьяе]|сент?\\.?|september|sept?\\.?',
    'октябр[ьяе]|окт\\.?|october|oct\\.?',
    'ноябр[ьяе]|ноя\\.?|november|nov\\.?',
    'декабр[ьяе]|дек\\.?|december|dec\\.?',
  ];
  const monthPattern = `(?:${months.join('|')})`;
  const monthLookup = months.map(p => new RegExp(`^(?:${p})$`, 'iu'));
  const datePattern = () => new RegExp([
    '(?<iso>\\d{4}-\\d{2}-\\d{2})',
    '(?<dmy>\\d{1,2}(?<sep>[./-])\\d{1,2}(?:\\k<sep>(?:\\d{4}|\\d{2}))?)(?![./-]\\d)',
    `(?<written>\\d{1,2}\\s+${monthPattern}(?:[ \\t]+(?:\\d{4}|\\d{2})(?![:\\d]))?)`,
    `(?<writtenEn>${monthPattern}[ \\t]+\\d{1,2}(?:st|nd|rd|th)?(?:,?[ \\t]+\\d{4})?)`,
    '(?<relative>послезавтра|сегодня|завтра|day after tomorrow|tomorrow|today)'
  ].join('|'), 'giu');
  const markerPattern = () => /(?:дедлайн(?:а|ом|у|ы)?|deadline|due(?:\s+(?:date|on|by))?|срок(?:ом)?\s+(?:сдачи|исполнения|выполнения|доставки|оплаты|подачи)|крайний\s+срок|срок|не\s+(?:позже|позднее)|к\s+сроку|(?:сдать|закончить|завершить|отправить|подать|оплатить|выслать|сделать|вернуть|прислать)\s+(?:не\s+позднее\s+|до\s+|к\s+)?|(?:submit|deliver|finish|send|pay)\s+by|(?:заказ|договор|сч[её]т|заявк[аи]|издан|создан|выдан|получен|начало|покупк[аи]|оплат[аы])(?:[ \t]+(?:№\s*[\w-]+|дата))?[ \t]*(?:от|дата|оформлен[ао]?)?|date\s+of\s+order|(?:order(?:ed)?|issued|created|received|purchased)(?:\s+(?:on|date))?|от(?=\s*\d))/giu;
  const nonDeadline = /^(?:заказ|договор|сч[её]т|заявк|издан|создан|выдан|получен|начало|покупк|оплат[аы]|date\s+of|order|issued|created|received|purchased|от$)/iu;
  const isWord = ch => !!ch && /[\p{L}\p{N}_]/u.test(ch);
  const negation = /(?:^|[^\p{L}])(?:не|без|нет|no|not|without)[ \t]+$/iu;
  const removed = /(?:отмен(?:[её]н|ил|я)|убран|ошиб|неактуаль|cancel|reschedul|перен[её]с|вместо|замен[её]н)/iu;
  const cancelled = s => {
    const m = removed.exec(s);
    return m && !negation.test(s.slice(0,m.index));
  };
  const movedTo = /(?:перен[её]с[а-яё]*[ \t]+на|rescheduled[ \t]+(?:to|for))[ \t]*$/iu;
  const movedFrom = /(?:^|[^\p{L}])(?:(?:перен[её]с[а-яё]*|перенос(?:ят|ится|им|или))[ \t]+с|(?:moved|rescheduled)[ \t]+from)[ \t]*$/iu;
  const rangeFrom = /(?:^|[^\p{L}])(?:с|from)[ \t]*$/iu;
  const rangeJoin = /^(?:до|по|through|until|to)(?![\p{L}])/iu;
  const hardBreak = /[;\n\r!?]|\.(?=\s|$)/u;
  const timeAfter = /^[ \t]*(?:[,·–—][ \t]*)?(?:(?:в|к|до|at|by)[ \t]*)?([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/iu;
  function nearestDate(y, m, d, ref) {
    if (y != null) return civil(y < 100 ? y + 2000 : y, m, d);
    // Missing year stays in the current year, instead of silently shifting
    // an overdue date to next year. Invalid days remain invalid.
    return civil(ref.getFullYear(), m, d);
  }
  function parseToken(groups, value, ref) {
    if (groups.iso) return readDate(groups.iso);
    if (groups.dmy) {
      const [d, m, y] = groups.dmy.split(/[./-]/u).map(Number);
      return nearestDate(y, m, d, ref);
    }
    if (groups.written || groups.writtenEn) {
      const parts = value.trim().replace(/,/gu, '').split(/\s+/u);
      const en = !!groups.writtenEn;
      const m = 1 + monthLookup.findIndex(pattern => pattern.test(parts[en ? 0 : 1]));
      return nearestDate(parts[2] == null ? null : Number(parts[2]), m, parseInt(parts[en ? 1 : 0], 10), ref);
    }
    const normalized = value.toLowerCase();
    const step = /послезавтра|day after/u.test(normalized) ? 2 : /завтра|tomorrow/u.test(normalized) ? 1 : 0;
    const date = new Date(ref);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + step);
    return readDate(dateKey(date));
  }
  function beforeMarker(prefix) {
    let best = null;
    for (const match of prefix.matchAll(markerPattern())) {
      if (isWord(prefix[match.index - 1]) || isWord(prefix[match.index + match[0].length])) continue;
      const cue = match[0].trim();
      const leading = prefix.slice(0, match.index);
      const tail = prefix.slice(match.index + match[0].length);
      if (!cue || tail.length > 38 || cancelled(tail)) continue;
      // Weak phrases such as «срок» need a date nearby, not across a clause.
      if (tail.replace(/[\s:,.«»()[\]–—-]+/g, ' ').trim().split(/\s+/u).length > 4) continue;
      best = {cue, start:match.index, positive:!nonDeadline.test(cue) && !negation.test(leading)};
    }
    return best;
  }
  function deadlineDates(input, relativeTo = new Date()) {
    if (typeof input !== 'string' || !Number.isFinite(+relativeTo)) return [];
    const ref = new Date(relativeTo);
    const text = input.slice(0, 32768).replace(/[\u00a0\u202f]/g, ' ');
    const found = [], seen = new Set();
    let activeCueIndex = -2, rangeEndIndex = -1, rangeIsDeadline = false;
    const matches = [];
    for (const match of text.matchAll(datePattern())) {
      const i = match.index, end = i + match[0].length;
      const gluedCue = /(?:^|[^\p{L}])(?:от|до|дедлайн)$/iu.test(text.slice(Math.max(0, i - 16), i));
      if ((isWord(text[i - 1]) && !gluedCue) || (isWord(text[end]) && !/^T\d{2}:\d{2}/u.test(text.slice(end, end + 6)))) continue;
      matches.push({match, i, end});
      if (matches.length >= 1000) break;
    }
    for (let k = 0; k < matches.length && found.length < 24; ++k) {
      const {match, i, end} = matches[k];
      const d = parseToken(match.groups, match[0], ref);
      if (!d) continue;
      const previousEnd = matches[k - 1]?.end ?? 0;
      const nextStart = matches[k + 1]?.i ?? text.length;
      const head = text.slice(Math.max(previousEnd, i - 100), i);
      const prefix = head.split(hardBreak).at(-1);
      let suffix = text.slice(end, Math.min(nextStart, end + 70)).split(hardBreak)[0];
      const postTime = timeAfter.exec(suffix.replace(/^T(?=\d)/u, ' '));
      let time = postTime ? `${pad(Number(postTime[1]))}:${postTime[2]}` : null;
      if (postTime) suffix = suffix.slice(postTime[0].length);
      const moved = movedFrom.exec(prefix);
      let cue = beforeMarker(moved ? prefix.slice(0, moved.index) : prefix);
      if (!cue && k === rangeEndIndex) cue = {cue:prefix.trim(),start:0,positive:rangeIsDeadline};
      if (!cue && activeCueIndex === k - 1 && movedTo.test(prefix)) cue = {cue:prefix.trim(),start:0,positive:true};
      if (!cue && /^(?:до|к|by)[ \t]*$/iu.test(prefix.trim())) cue = {cue:prefix.trim(), start:0, positive:true};
      const postfix = /^[ \t]*(?:[–—:=()-][ \t]*)?(дедлайн(?:а)?|deadline|срок\s+сдачи|крайний\s+срок)(?![\p{L}\p{N}])/iu.exec(suffix);
      // In "date1 deadline date2" the marker belongs to date2.
      const markerBelongsToNext = postfix && nextStart < text.length &&
        !text.slice(end + (postTime?.[0].length ?? 0) + postfix[0].length, nextStart).trim();
      // Bind the endpoint to a real deadline cue, not any two dates in a
      // note. In particular «с ... по ...» and moved appointments have no
      // marker of their own at the second date. Don't bridge other clauses.
      if (rangeFrom.test(prefix)) {
        const after = suffix.trimStart();
        const join = rangeJoin.exec(after) || (moved && /^на(?![\p{L}])/iu.exec(after));
        if (join) {
          if (nextStart < text.length && nextStart - end <= 64 &&
              text.slice(end + (postTime?.[0].length ?? 0), nextStart).trim() === join[0]) {
            rangeEndIndex = k + 1;
            rangeIsDeadline = cue?.positive === true;
          }
          continue;
        }
      }
      if (cue?.positive === false || (!cue && (!postfix || markerBelongsToNext))) continue;
      if (cue?.positive) activeCueIndex = k;
      if (moved || cancelled(suffix)) continue;
      if (!time) {
        const preTime = /(?:до|к|в|by|at)[ \t]+([01]?\d|2[0-3]):([0-5]\d)[ \t]*$/iu.exec(prefix);
        if (preTime) time = `${pad(Number(preTime[1]))}:${preTime[2]}`;
      }
      const date = dateKey(d), key = date + 'T' + (time || '');
      if (seen.has(key)) continue;
      seen.add(key);
      const anchor = Math.max(0, i - prefix.length + (cue?.start ?? prefix.length));
      const sourceEnd = end + (postTime?.[0].length ?? 0) + (!cue && postfix ? postfix[0].length : 0);
      const context = labelText(text.slice(anchor, sourceEnd));
      found.push({date, time, source:context});
    }
    return found;
  }
  const api = Object.freeze({MAX_ITEMS, MIN_YEAR, MAX_YEAR, dateKey, timeKey, readDate, readDateUtc, dueAt, labelText, clean, deadlineDates});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') Object.defineProperty(window, 'fnsPlannerCore', {value:api});
})();
