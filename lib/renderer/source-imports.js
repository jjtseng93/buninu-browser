import { Parser as Acorn, tokTypes as tt } from "../../vendor/acorn/dist/acorn.mjs";

const expressions = new WeakMap();
const none = Object.freeze([]);

// Both module transforms consume this parser's Program. Keep the positions
// off the AST so other visitors still see each expression exactly once.
export function moduleImportExpressions(program) {
  return expressions.get(program) ?? none;
}

// Keep original token coordinates for member reads, source restoration and
// module transformation. In particular neither obj.import.source() nor a
// normal default import named "source" is source-phase syntax.
export const Parser = Acorn.extend(Base => class extends Base {
  parse() {
    const program = super.parse();
    if (this.importExpressions) expressions.set(program, this.importExpressions);
    return program;
  }

  parseExprImport(forNew) {
    const node = super.parseExprImport(forNew);
    if (this.inModule) (this.importExpressions ??= []).push(node);
    return node;
  }

  parseImportMeta(node) {
    // A plain import.meta needs no extra tokenizer for source-phase syntax.
    // Acorn still checks the entire identifier and all normal syntax rules.
    if (this.input.startsWith("meta", this.end)) return super.parseImportMeta(node);
    const ahead = new Base({ecmaVersion: "latest"}, this.input, this.end);
    if (ahead.getToken().value !== "source") return super.parseImportMeta(node);
    this.next();
    if (!this.isContextual("source")) this.unexpected();
    node.phase = "source";
    node.sourceEnd = this.end;
    delete node.meta;
    this.next();
    if (this.type !== tt.parenL) this.unexpected();
    return this.parseDynamicImport(node);
  }

  parseImportSpecifiers() {
    if (this.isContextual("source")) {
      const ahead = new Base({ecmaVersion: "latest"}, this.input, this.end);
      const name = ahead.getToken();
      if (name.type === tt.name && (name.value !== "from" || ahead.getToken().value === "from")) {
        this.next();
        const binding = this.parseImportDefaultSpecifier();
        binding.phase = "source";
        return [binding];
      }
    }
    return super.parseImportSpecifiers();
  }
});
