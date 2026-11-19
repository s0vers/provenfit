const directive = /^\s*(@ts-|oxlint-(disable|enable)|@vitest-environment\b)/

export function isDirective(text) {
  return directive.test(text)
}

const plugin = {
  meta: { name: "provenfit" },
  rules: {
    "no-comments": {
      meta: {
        type: "suggestion",
        docs: { description: "Code carries no comments; the reasons go in ARCHITECTURE.md" },
        messages: { comment: "No comments in code. Put the reason in ARCHITECTURE.md." },
        schema: [],
      },
      create(context) {
        return {
          Program() {
            for (const comment of context.sourceCode.getAllComments()) {
              if (comment.type === "Shebang" || isDirective(comment.value)) continue
              context.report({ loc: comment.loc, messageId: "comment" })
            }
          },
        }
      },
    },
  },
}

export default plugin
