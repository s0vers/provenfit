const stopwords = new Set(
  "a an and are as at be by for from has have in is it its of on or our that the their this to we with you your will who what work working team role years year experience".split(
    " ",
  ),
)

const levels = new Set(
  "senior sr junior jr lead principal staff i ii iii iv mid entry level".split(" "),
)

const spellings: [word: string, pattern: string][] = [
  ["fullstack", "full[\\s-]*stack"],
  ["frontend", "front[\\s-]*end"],
  ["backend", "back[\\s-]*end"],
  ["engineer", "engineer|developer|dev|eng"],
]

export function titleWords(title: string) {
  let text = title.toLowerCase()
  for (const [word, pattern] of spellings)
    text = text.replace(new RegExp(`\\b(${pattern})\\b`, "g"), word)
  const words = text.match(/[a-z0-9][a-z0-9+#.]*[a-z0-9+#]|[a-z0-9]/g) ?? []
  return words.filter((word) => !stopwords.has(word) && !levels.has(word))
}

export const wordPattern = (word: string) =>
  spellings.find(([unified]) => unified === word)?.[1] ??
  word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export function matchesTitle(jobTitle: string, titles: string[]) {
  const have = new Set(titleWords(jobTitle))
  return titles.some((title) => {
    const need = titleWords(title)
    return need.length > 0 && need.every((word) => have.has(word))
  })
}
