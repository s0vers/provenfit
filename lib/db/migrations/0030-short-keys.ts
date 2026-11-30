import type { Migration } from "../migrate"

export const shortKeys: Migration = {
  id: "0030-short-keys",
  sql: String.raw`
update messages set text = regexp_replace(text, '\m(sk-[[:alnum:]_-]{4})[[:alnum:]_-]{12,}([[:alnum:]_-]{4})(?![[:alnum:]_-])', '\1…\2', 'g')
where text ~ '\msk-[[:alnum:]_-]{20,}';
update messages set text = regexp_replace(text, '\m(AIza[[:alnum:]_-]{3})[[:alnum:]_-]{23,}([[:alnum:]_-]{4})(?![[:alnum:]_-])', '\1…\2', 'g')
where text ~ '\mAIza[[:alnum:]_-]{30,}';
update messages set text = regexp_replace(text, '\m(gh[pousr]_[[:alnum:]]{3})[[:alnum:]]{23,}([[:alnum:]]{4})(?![[:alnum:]])', '\1…\2', 'g')
where text ~ '\mgh[pousr]_[[:alnum:]]{30,}';
update messages set text = regexp_replace(text, '\m(github_)pat_[[:alnum:]_]{26,}([[:alnum:]_]{4})(?![[:alnum:]_])', '\1…\2', 'g')
where text ~ '\mgithub_pat_[[:alnum:]_]{30,}';
`,
}
