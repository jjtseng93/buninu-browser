import { Parser as Acorn, tokTypes as tt } from "../../vendor/acorn/dist/acorn.mjs";

// Keep original token coordinates for member reads, source restoration and
// module transformation. In particular neither obj.import.source() nor a
// normal default import named "source" is source-phase syntax.
export const Parser = Acorn.extend(Base => class extends Base {
  parseImportMeta(node) {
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
