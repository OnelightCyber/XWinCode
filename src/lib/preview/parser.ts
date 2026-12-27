import { applyDirectives, type Platform } from "./directives";
import { lex, SyntaxError, type StrChunk, type Token } from "./lexer";

export interface Arg {
  label: string | null;
  value: Expr;
  ref?: boolean;
}

export interface Trailing {
  label: string | null;
  fn: Closure;
}

export interface Closure {
  k: "closure";
  params: string[];
  body: Stmt[];
  pos: number;
}

export interface StrExpr {
  k: "str";
  parts: (string | { e: Expr; fmt: string | null; style?: Expr })[];
  pos: number;
}

export type Expr =
  | { k: "num"; v: number; float: boolean; pos: number }
  | StrExpr
  | { k: "bool"; v: boolean; pos: number }
  | { k: "nil"; pos: number }
  | { k: "id"; name: string; pos: number; of?: string }
  | { k: "member"; base: Expr | null; name: string; pos: number }
  | { k: "call"; callee: Expr; args: Arg[]; trailing: Trailing[]; pos: number }
  | { k: "sub"; base: Expr; args: Arg[]; pos: number }
  | Closure
  | { k: "bin"; op: string; l: Expr; r: Expr; pos: number }
  | { k: "un"; op: string; e: Expr; pos: number }
  | { k: "try"; force: boolean; e: Expr; pos: number }
  | { k: "tern"; c: Expr; a: Expr; b: Expr; pos: number }
  | { k: "array"; items: Expr[]; pos: number }
  | { k: "dict"; entries: [Expr, Expr][]; pos: number }
  | { k: "keypath"; path: string[]; pos: number }
  | { k: "tuple"; items: Arg[]; pos: number }
  | { k: "ifexpr"; conds: Cond[]; a: Stmt[]; b: Stmt[] | null; pos: number };

export type Cond = { k: "expr"; e: Expr } | { k: "let"; name: string; e: Expr } | { k: "case"; pattern: Expr; e: Expr };

export interface SwitchCase {
  patterns: Expr[] | null;
  guards: (Expr | null)[];
  body: Stmt[];
}

export type Stmt =
  | { k: "expr"; e: Expr; pos: number; end?: number; file?: string }
  | { k: "decl"; names: string[]; init: Expr | null; type: string | null; pos: number; fn?: Method }
  | { k: "assign"; target: Expr; op: string; value: Expr; pos: number }
  | { k: "if"; conds: Cond[]; then: Stmt[]; else: Stmt[] | null; pos: number }
  | { k: "guard"; conds: Cond[]; else: Stmt[]; pos: number }
  | { k: "for"; names: string[]; seq: Expr; where: Expr | null; body: Stmt[]; pos: number }
  | { k: "while"; conds: Cond[]; body: Stmt[]; after?: boolean; pos: number }
  | { k: "switch"; subject: Expr; cases: SwitchCase[]; pos: number }
  | { k: "return"; e: Expr | null; pos: number }
  | { k: "break"; pos: number }
  | { k: "continue"; pos: number }
  | { k: "seq"; body: Stmt[]; pos: number }
  | { k: "do"; body: Stmt[]; catches: Catch[]; pos: number }
  | { k: "throw"; e: Expr; pos: number }
  | { k: "defer"; body: Stmt[]; pos: number };

export interface Catch {
  name: string | null;
  type: string | null;
  pattern: Expr | null;
  body: Stmt[];
}

export interface Accessor {
  param: string;
  body: Stmt[];
}

export interface Property {
  name: string;
  attrs: string[];
  attrArgs?: Arg[];
  isStatic: boolean;
  isLazy: boolean;
  mutable: boolean;
  type: string | null;
  init: Expr | null;
  getter: Stmt[] | null;
  setter: Accessor | null;
  didSet: Accessor | null;
  willSet: Accessor | null;
  pos: number;
  file?: string;
}

export interface Param {
  label: string | null;
  name: string;
  type: string;
  def: Expr | null;
  inout?: boolean;
}

export interface Method {
  name: string;
  params: Param[];
  body: Stmt[];
  isStatic: boolean;
  ret: string | null;
  pos: number;
  file?: string;
  generics?: string[];
}

export interface EnumCase {
  name: string;
  raw: Expr | null;
  payload?: { label: string | null; type: string }[];
}

export interface TypeDecl {
  kind: "struct" | "class" | "enum" | "extension";
  name: string;
  inherits: string[];
  props: Property[];
  methods: Method[];
  cases: EnumCase[];
  inits: Method[];
  main: boolean;
  attrs: string[];
  pos: number;
  file?: string;
  owner?: string;
  short?: string;
}

export interface ProtocolDecl {
  name: string;
  inherits: string[];
}

export interface PreviewDecl {
  name: string | null;
  body: Stmt[];
  pos: number;
  traits: Expr[];
  family?: Expr;
  timeline?: Stmt[];
  provider?: Stmt[];
}

export interface FileAST {
  types: TypeDecl[];
  protocols: ProtocolDecl[];
  previews: PreviewDecl[];
  funcs: Method[];
  globals: Property[];
}

export function emptyAST(): FileAST {
  return { types: [], protocols: [], previews: [], funcs: [], globals: [] };
}

const MODIFIERS = new Set([
  "private",
  "fileprivate",
  "internal",
  "public",
  "open",
  "static",
  "final",
  "lazy",
  "mutating",
  "nonmutating",
  "override",
  "weak",
  "unowned",
  "dynamic",
  "nonisolated",
  "required",
  "convenience",
  "indirect",
  "isolated",
  "consuming",
  "borrowing",
]);

const BINARY: Record<string, number> = {
  "||": 1,
  "&&": 2,
  "==": 3,
  "!=": 3,
  "===": 3,
  "!==": 3,
  "<": 3,
  ">": 3,
  "<=": 3,
  ">=": 3,
  "??": 4,
  "...": 5,
  "..<": 5,
  "+": 6,
  "-": 6,
  "|": 6,
  "^": 6,
  "*": 7,
  "/": 7,
  "%": 7,
  "&": 7,
  "&+": 6,
  "&-": 6,
  "&*": 7,
  "<<": 8,
  ">>": 8,
};

const ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "&+=", "&-=", "&*=", "<<=", ">>=", "^=", "|=", "&="]);

const ACCESSORS = new Set(["get", "set", "willSet", "didSet", "_read", "_modify"]);

type Accessors = Pick<Property, "getter" | "setter" | "didSet" | "willSet">;

const MAX_DEPTH = 400;
const TOO_DEEP = "This code is nested too deeply to preview";

const TOP_STARTS = new Set(["struct", "class", "enum", "extension", "actor", "func", "import", "protocol", "let", "var", "typealias"]);

const MEMBER_STARTS = new Set([
  "var",
  "let",
  "func",
  "init",
  "case",
  "struct",
  "class",
  "enum",
  "extension",
  "private",
  "fileprivate",
  "public",
  "internal",
  "static",
  "subscript",
  "deinit",
  "typealias",
]);

class Parser {
  private i = 0;
  errors: SyntaxError[] = [];
  nested: TypeDecl[] = [];

  constructor(
    private t: Token[],
    private src: string,
    private fileId?: string,
    private depth = 0,
  ) {}

  private nest<T>(run: () => T): T {
    if (this.depth >= MAX_DEPTH) throw new SyntaxError(TOO_DEEP, this.tok.pos);
    this.depth++;
    try {
      return run();
    } finally {
      this.depth--;
    }
  }

  private get tok(): Token {
    return this.t[this.i];
  }

  private kindIs(kind: Token["kind"]): boolean {
    return this.t[this.i].kind === kind;
  }

  private atEnd(): boolean {
    return this.t[this.i].kind === "eof";
  }

  private peek(n = 1): Token {
    return this.t[Math.min(this.i + n, this.t.length - 1)];
  }

  private next(): Token {
    const tok = this.t[this.i];
    if (this.i < this.t.length - 1) this.i++;
    return tok;
  }

  private is(value: string, kind?: Token["kind"]): boolean {
    const tok = this.tok;
    return tok.value === value && (kind ? tok.kind === kind : tok.kind === "punct" || tok.kind === "op" || tok.kind === "id");
  }

  private isPunct(value: string): boolean {
    return this.kindIs("punct") && this.tok.value === value;
  }

  private isKw(value: string): boolean {
    return this.kindIs("id") && this.tok.value === value;
  }

  private eat(value: string): boolean {
    if (this.is(value)) {
      this.next();
      return true;
    }
    return false;
  }

  private expect(value: string): Token {
    if (!this.is(value)) throw new SyntaxError(`Expected '${value}'`, this.tok.pos);
    return this.next();
  }

  private ident(): string {
    const tok = this.tok;
    if (tok.kind !== "id") throw new SyntaxError("Expected a name", tok.pos);
    this.next();
    return tok.value;
  }

  private skipBalanced(open: string, close: string) {
    let depth = 0;
    do {
      if (this.tok.kind === "eof") return;
      if (this.isPunct(open) || (open === "<" && this.tok.value === "<")) depth++;
      else if (this.isPunct(close) || (close === ">" && this.tok.value === ">")) depth--;
      else if (close === ">" && this.tok.value === ">>") depth -= 2;
      this.next();
    } while (depth > 0);
  }

  private attrArgs(name: string): Arg[] | undefined {
    if ((name !== "Query" && name !== "Relationship" && name !== "Parameter") || !this.isPunct("(")) return undefined;
    const save = this.i;
    try {
      return this.args();
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
      return undefined;
    } finally {
      this.i = save;
    }
  }

  private skipAttrArgs(): string {
    if (!this.isPunct("(") || this.tok.space) return "";
    const start = this.tok.pos;
    this.skipBalanced("(", ")");
    return this.src.slice(start, this.t[this.i - 1].end);
  }

  private typeText(stop: (tok: Token) => boolean): string {
    const start = this.tok.pos;
    let depth = 0;
    let end = start;
    while (!this.atEnd()) {
      const tok = this.tok;
      if (depth === 0 && (stop(tok) || (tok.kind === "punct" && (tok.value === "}" || tok.value === ";")))) break;
      if (tok.value === "<" || tok.value === "(" || tok.value === "[") depth++;
      else if (tok.value === ">" || tok.value === ")" || tok.value === "]") {
        if (depth === 0) break;
        depth--;
      } else if (tok.value === ">>") {
        if (depth < 2) break;
        depth -= 2;
      } else if (tok.value === "->" && depth === 0) {
        end = tok.end;
        this.next();
        continue;
      }
      end = tok.end;
      this.next();
      if (depth === 0 && this.tok.nl && !["?", "!", "->", "&", "."].includes(this.tok.value)) break;
    }
    return this.src.slice(start, end).trim();
  }

  file(): FileAST {
    const ast = emptyAST();
    while (!this.atEnd()) {
      const before = this.i;
      try {
        this.topLevel(ast);
      } catch (e) {
        if (e instanceof RangeError) this.errors.push(new SyntaxError(TOO_DEEP, this.t[before]?.pos ?? 0));
        else if (e instanceof SyntaxError) this.errors.push(e);
        else throw e;
        this.skipDecl(before, TOP_STARTS);
      }
    }
    ast.types.push(...this.nested);
    return ast;
  }

  private skipDecl(start: number, starts: Set<string>) {
    this.i = start;
    let depth = 0;
    let first = true;
    while (!this.atEnd()) {
      const tok = this.tok;
      if (!first && depth === 0 && tok.nl && (tok.kind === "attr" || tok.kind === "pound" || starts.has(tok.value))) return;
      if (tok.kind === "punct" && tok.value === "{") depth++;
      else if (tok.kind === "punct" && tok.value === "}") {
        if (depth === 0) return;
        depth--;
      }
      first = false;
      this.next();
    }
  }

  private topLevel(ast: FileAST) {
    const attrs: string[] = [];
    while (this.kindIs("attr")) {
      const name = this.next().value;
      attrs.push(name + this.skipAttrArgs());
    }
    while (this.kindIs("id") && MODIFIERS.has(this.tok.value)) this.next();
    const tok = this.tok;
    if (tok.kind === "pound") {
      if (tok.value === "Preview") {
        this.next();
        let name: string | null = null;
        let traits: Expr[] = [];
        let family: Expr | undefined;
        if (this.isPunct("(")) {
          const args = this.args();
          const from = args.findIndex((a) => a.label === "traits");
          if (from >= 0) traits = args.slice(from).map((a) => a.value);
          family = args.find((a) => a.label === "as")?.value;
          const first = args.find((a) => a.label === null);
          if (first?.value.k === "str") name = first.value.parts.filter((p) => typeof p === "string").join("");
        }
        const body = this.block();
        const extra: Record<string, Stmt[]> = {};
        while (this.kindIs("id") && this.peek().value === ":" && this.peek(2).value === "{") {
          const label = this.next().value;
          this.next();
          extra[label] = this.block();
        }
        ast.previews.push({ name, body, pos: tok.pos, traits, ...(family ? { family } : {}), ...(extra.timeline ? { timeline: extra.timeline } : {}), ...(extra.timelineProvider ? { provider: extra.timelineProvider } : {}) });
        return;
      }
      this.next();
      if (this.isPunct("(")) this.skipBalanced("(", ")");
      return;
    }
    if (tok.kind !== "id") {
      this.next();
      return;
    }
    switch (tok.value) {
      case "import":
        this.next();
        while (!this.tok.nl && !this.atEnd()) this.next();
        return;
      case "struct":
      case "class":
      case "actor":
      case "enum":
      case "extension":
        ast.types.push(this.typeDecl(attrs));
        return;
      case "protocol": {
        this.next();
        const name = this.kindIs("id") ? this.next().value : "";
        const inherits: string[] = [];
        if (this.eat(":")) {
          do {
            inherits.push(this.typeText((t) => t.value === "," || t.value === "{" || t.value === "where"));
          } while (this.eat(","));
        }
        while (!this.isPunct("{") && !this.atEnd()) this.next();
        this.skipBalanced("{", "}");
        if (name) ast.protocols.push({ name, inherits });
        return;
      }
      case "typealias":
        this.next();
        while (!this.tok.nl && !this.atEnd()) this.next();
        return;
      case "func":
        ast.funcs.push(this.method(false));
        return;
      case "let":
      case "var":
        ast.globals.push(...this.properties(attrs, false, false));
        return;
      default:
        this.next();
    }
  }

  private typeDecl(attrs: string[]): TypeDecl {
    return this.nest(() => this.typeDeclBody(attrs));
  }

  private typeDeclBody(attrs: string[]): TypeDecl {
    const kw = this.next();
    const kind = (kw.value === "actor" ? "class" : kw.value) as TypeDecl["kind"];
    const listed = kind === "extension" && this.isPunct("[") ? this.castType() : null;
    let name = listed === null ? this.ident() : listed.includes(":") ? "Dictionary" : "Array";
    while (this.isPunct(".") && this.peek().kind === "id") {
      this.next();
      name = this.ident();
    }
    if (this.tok.value === "<") this.skipBalanced("<", ">");
    const inherits: string[] = [];
    if (this.eat(":")) {
      do {
        inherits.push(this.typeText((t) => t.value === "," || t.value === "{" || t.value === "where"));
      } while (this.eat(","));
    }
    if (this.isKw("where")) while (!this.isPunct("{") && !this.atEnd()) this.next();
    const decl: TypeDecl = {
      kind,
      name,
      inherits,
      props: [],
      methods: [],
      cases: [],
      inits: [],
      main: attrs.includes("main"),
      attrs,
      pos: kw.pos,
      file: this.fileId,
    };
    this.expect("{");
    while (!this.isPunct("}") && !this.atEnd()) {
      const before = this.i;
      try {
        this.member(decl);
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
        this.errors.push(e);
        this.skipDecl(before, MEMBER_STARTS);
        continue;
      }
      if (this.i === before) this.next();
    }
    this.expect("}");
    return decl;
  }

  private member(decl: TypeDecl) {
    const attrs: string[] = [];
    let given: Arg[] | undefined;
    let isStatic = false;
    let isLazy = false;
    for (;;) {
      if (this.kindIs("attr")) {
        const name = this.next().value;
        given = this.attrArgs(name) ?? given;
        attrs.push(name + this.skipAttrArgs());
      } else if (this.kindIs("id") && MODIFIERS.has(this.tok.value)) {
        if (this.tok.value === "static") isStatic = true;
        if (this.tok.value === "lazy") isLazy = true;
        this.next();
        if (this.isPunct("(")) this.skipBalanced("(", ")");
      } else if (this.isKw("class") && ["var", "func", "let"].includes(this.peek().value)) {
        isStatic = true;
        this.next();
      } else break;
    }
    const tok = this.tok;
    if (tok.kind === "pound") {
      this.next();
      if (this.tok.value === "<") this.skipBalanced("<", ">");
      if (this.isPunct("(")) this.skipBalanced("(", ")");
      return;
    }
    if (tok.kind !== "id") {
      this.next();
      return;
    }
    switch (tok.value) {
      case "var":
      case "let": {
        const list = this.properties(attrs, isStatic, isLazy);
        const initial = attrs.some((a) => a.startsWith("Parameter")) ? given?.find((a) => a.label === "default")?.value : undefined;
        for (const made of list) decl.props.push({ ...made, ...(given ? { attrArgs: given } : {}), ...(initial && !made.init ? { init: initial } : {}) });
        return;
      }
      case "func":
        decl.methods.push(this.method(isStatic));
        return;
      case "init": {
        this.next();
        if (this.is("?") || this.is("!")) this.next();
        const params = this.params();
        while (this.isKw("throws") || this.isKw("async") || this.isKw("rethrows")) this.next();
        const body = this.isPunct("{") ? this.block() : [];
        decl.inits.push({ name: "init", params, body, isStatic: false, ret: null, pos: tok.pos, file: this.fileId });
        return;
      }
      case "case":
        this.next();
        do {
          const name = this.ident();
          const payload = this.isPunct("(") ? this.payload() : undefined;
          let raw: Expr | null = null;
          if (this.eat("=")) raw = this.expr();
          decl.cases.push({ name, raw, ...(payload ? { payload } : {}) });
        } while (this.eat(","));
        return;
      case "struct":
      case "class":
      case "enum":
      case "actor":
      case "extension": {
        const inner = this.typeDecl(attrs);
        inner.owner ??= decl.name;
        this.nested.push(inner);
        return;
      }
      case "subscript": {
        this.next();
        if (this.tok.value === "<") this.skipBalanced("<", ">");
        const params = this.params();
        const ret = this.eat("->") ? this.typeText((t) => t.value === "{" || t.value === "where") : null;
        if (this.isKw("where")) while (!this.isPunct("{") && !this.atEnd()) this.next();
        const body = this.isPunct("{") ? (this.accessors(true).getter ?? []) : [];
        decl.methods.push({ name: "subscript", params, body, isStatic, ret, pos: tok.pos, file: this.fileId });
        return;
      }
      case "deinit":
      case "typealias":
      case "associatedtype":
        this.next();
        while (!this.isPunct("{") && !this.tok.nl && !this.atEnd()) this.next();
        if (this.isPunct("{")) this.skipBalanced("{", "}");
        return;
      default:
        this.next();
    }
  }

  private properties(attrs: string[], isStatic: boolean, isLazy: boolean): Property[] {
    const kw = this.next();
    let name: string;
    if (this.isPunct("(")) {
      this.skipBalanced("(", ")");
      name = "_";
    } else name = this.ident();
    let type: string | null = null;
    if (this.eat(":")) type = this.typeText((t) => t.value === "=" || t.value === "{" || t.value === ",");
    let init: Expr | null = null;
    let acc: Accessors = { getter: null, setter: null, didSet: null, willSet: null };
    if (this.eat("=")) init = this.expr();
    if (this.isPunct("{") && (!this.tok.nl || init === null)) acc = this.accessors(init === null);
    const shared = { attrs, isStatic, isLazy, mutable: kw.value === "var", file: this.fileId };
    const list: Property[] = [{ name, ...shared, type, init, ...acc, pos: kw.pos }];
    while (this.eat(",")) {
      const pos = this.tok.pos;
      const next = this.ident();
      const kind = this.eat(":") ? this.typeText((t) => t.value === "=" || t.value === ",") : null;
      const value = this.eat("=") ? this.expr() : null;
      list.push({ name: next, ...shared, type: kind, init: value, getter: null, setter: null, didSet: null, willSet: null, pos });
    }
    for (let i = list.length - 2; i >= 0; i--) if (!list[i].type && !list[i].init && !list[i].getter) list[i].type = list[i + 1].type;
    return list;
  }

  private observerAhead(): boolean {
    const next = this.peek();
    return next.kind === "id" && (next.value === "didSet" || next.value === "willSet") && ["{", "("].includes(this.peek(2).value);
  }

  private accessors(allowBody: boolean): Accessors {
    const out: Accessors = { getter: null, setter: null, didSet: null, willSet: null };
    const save = this.i;
    this.expect("{");
    let j = this.i;
    const last = this.t.length - 1;
    while (j < last && (this.t[j].kind === "attr" || (this.t[j].kind === "id" && (this.t[j].value === "mutating" || this.t[j].value === "nonmutating")))) j++;
    const head = this.t[j];
    const after = this.t[Math.min(j + 1, last)];
    const isAccessor = head.kind === "id" && ACCESSORS.has(head.value) && (["{", "(", "}", "async", "throws", "get", "set"].includes(after.value) || after.nl);
    if (!isAccessor) {
      this.i = save;
      if (allowBody) out.getter = this.block();
      else this.skipBalanced("{", "}");
      return out;
    }
    while (!this.isPunct("}") && !this.atEnd()) {
      while (this.kindIs("attr") || this.isKw("mutating") || this.isKw("nonmutating")) this.next();
      const which = this.ident();
      let param: string | null = null;
      if (this.isPunct("(")) {
        this.next();
        if (this.kindIs("id")) param = this.next().value;
        while (!this.isPunct(")") && !this.atEnd()) this.next();
        this.expect(")");
      }
      while (this.isKw("async") || this.isKw("throws")) this.next();
      if (!this.isPunct("{")) continue;
      const body = this.block();
      if (which === "get" || which === "_read") out.getter = body;
      else if (which === "set" || which === "_modify") out.setter = { param: param ?? "newValue", body };
      else if (which === "didSet") out.didSet = { param: param ?? "oldValue", body };
      else if (which === "willSet") out.willSet = { param: param ?? "newValue", body };
    }
    this.expect("}");
    return out;
  }

  private payload(): { label: string | null; type: string }[] {
    const out: { label: string | null; type: string }[] = [];
    this.expect("(");
    while (!this.isPunct(")") && !this.atEnd()) {
      let label: string | null = null;
      if (this.kindIs("id") && this.peek().kind === "punct" && this.peek().value === ":") {
        label = this.ident();
        this.next();
      }
      const type = this.typeText((t) => t.value === "," || t.value === ")" || t.value === "=");
      if (this.eat("=")) this.expr();
      out.push({ label: label === "_" ? null : label, type });
      if (!this.eat(",")) break;
    }
    this.expect(")");
    return out;
  }

  private compoundName(): boolean {
    let i = 1;
    for (;;) {
      const name = this.peek(i);
      const colon = this.peek(i + 1);
      if (name.kind !== "id" && name.value !== "_") return false;
      if (colon.kind !== "punct" || colon.value !== ":") return false;
      const after = this.peek(i + 2);
      if (after.kind === "punct" && after.value === ")") return true;
      i += 2;
    }
  }

  private params(): Param[] {
    const out: Param[] = [];
    this.expect("(");
    while (!this.isPunct(")") && !this.atEnd()) {
      while (this.kindIs("attr")) this.next();
      const first = this.ident();
      let label: string | null = first;
      let name = first;
      if (this.kindIs("id")) {
        name = this.ident();
        label = first === "_" ? null : first;
      }
      this.expect(":");
      let inout = false;
      while (this.kindIs("attr") || this.isKw("inout") || this.isKw("sending")) inout = this.next().value === "inout" || inout;
      const type = this.typeText((t) => t.value === "," || t.value === ")" || t.value === "=");
      let def: Expr | null = null;
      if (this.eat("=")) def = this.expr();
      out.push(inout ? { label, name, type, def, inout } : { label, name, type, def });
      if (!this.eat(",")) break;
    }
    this.expect(")");
    return out;
  }

  private method(isStatic: boolean): Method {
    const kw = this.next();
    const name = this.kindIs("id") ? this.ident() : this.next().value;
    const generics = this.tok.value === "<" ? this.genericNames() : undefined;
    const params = this.params();
    while (this.isKw("async") || this.isKw("throws") || this.isKw("rethrows")) {
      this.next();
      if (this.isPunct("(")) this.skipBalanced("(", ")");
    }
    const ret = this.eat("->") ? this.typeText((t) => t.value === "{" || t.value === "where") : null;
    if (this.isKw("where")) while (!this.isPunct("{") && !this.atEnd()) this.next();
    const body = this.isPunct("{") ? this.block() : [];
    return { name, params, body, isStatic, ret, pos: kw.pos, file: this.fileId, generics };
  }

  private genericNames(): string[] {
    const from = this.i;
    this.skipBalanced("<", ">");
    const out: string[] = [];
    let depth = 0;
    let fresh = false;
    for (const tok of this.t.slice(from, this.i)) {
      if (tok.value === "<") {
        depth++;
        fresh = depth === 1;
      } else if (tok.value === ">") depth--;
      else if (tok.value === "," && depth === 1) fresh = true;
      else {
        if (fresh && tok.kind === "id") out.push(tok.value);
        fresh = false;
      }
    }
    return out;
  }

  block(): Stmt[] {
    this.expect("{");
    const body = this.stmts();
    this.expect("}");
    return body;
  }

  private stmts(): Stmt[] {
    const out: Stmt[] = [];
    while (!this.isPunct("}") && !this.atEnd()) {
      if (this.eat(";")) continue;
      if (this.kindIs("pound")) {
        this.next();
        if (this.isPunct("(")) this.skipBalanced("(", ")");
        while (!this.tok.nl && !this.isPunct("}") && !this.atEnd()) this.next();
        continue;
      }
      const before = this.i;
      out.push(this.stmt());
      if (this.i === before) this.next();
    }
    return out;
  }

  private stmt(): Stmt {
    return this.nest(() => this.stmtBody());
  }

  private stmtBody(): Stmt {
    const tok = this.tok;
    if (tok.kind === "attr") {
      this.next();
      this.skipAttrArgs();
      return this.stmt();
    }
    if (tok.kind === "id") {
      if (tok.value === "async" && (this.peek().value === "let" || this.peek().value === "var")) this.next();
      switch (this.tok.value) {
        case "let":
        case "var": {
          this.next();
          let names: string[];
          if (this.isPunct("(")) {
            this.next();
            names = [];
            while (!this.isPunct(")") && !this.atEnd()) {
              names.push(this.ident());
              this.eat(",");
            }
            this.expect(")");
          } else names = [this.ident()];
          let type: string | null = null;
          if (this.eat(":")) type = this.typeText((t) => t.value === "=" || t.value === ";" || t.value === ",");
          const init = this.eat("=") ? this.expr() : null;
          const first: Stmt = { k: "decl", names, init, type, pos: tok.pos };
          if (!this.isPunct(",")) return first;
          const body: Stmt[] = [first];
          while (this.eat(",")) {
            const name = this.ident();
            let more: string | null = null;
            if (this.eat(":")) more = this.typeText((t) => t.value === "=" || t.value === ";" || t.value === ",");
            body.push({ k: "decl", names: [name], init: this.eat("=") ? this.expr() : null, type: more, pos: this.tok.pos });
          }
          return { k: "seq", body, pos: tok.pos };
        }
        case "if": {
          this.next();
          const conds = this.conds();
          const then = this.block();
          let els: Stmt[] | null = null;
          if (this.isKw("else")) {
            this.next();
            els = this.isKw("if") ? [this.stmt()] : this.block();
          }
          return { k: "if", conds, then, else: els, pos: tok.pos };
        }
        case "guard": {
          this.next();
          const conds = this.conds();
          if (!this.isKw("else")) throw new SyntaxError("Expected 'else'", this.tok.pos);
          this.next();
          return { k: "guard", conds, else: this.block(), pos: tok.pos };
        }
        case "for": {
          this.next();
          while (this.isKw("try") || this.isKw("await")) this.next();
          if (this.isKw("case")) this.next();
          if (this.isKw("let") || this.isKw("var")) this.next();
          const names: string[] = [];
          if (this.isPunct("(")) {
            this.next();
            while (!this.isPunct(")") && !this.atEnd()) {
              names.push(this.ident());
              this.eat(",");
            }
            this.expect(")");
          } else names.push(this.ident());
          if (this.eat(":")) this.typeText((t) => t.value === "in");
          if (!this.isKw("in")) throw new SyntaxError("Expected 'in'", this.tok.pos);
          this.next();
          const seq = this.expr(true);
          let where: Expr | null = null;
          if (this.isKw("where")) {
            this.next();
            where = this.expr(true);
          }
          return { k: "for", names, seq, where, body: this.block(), pos: tok.pos };
        }
        case "while": {
          this.next();
          const conds = this.conds();
          return { k: "while", conds, body: this.block(), pos: tok.pos };
        }
        case "repeat": {
          this.next();
          const body = this.block();
          if (this.isKw("while")) {
            this.next();
            return { k: "while", conds: [{ k: "expr", e: this.expr() }], body, after: true, pos: tok.pos };
          }
          return { k: "if", conds: [{ k: "expr", e: { k: "bool", v: true, pos: tok.pos } }], then: body, else: null, pos: tok.pos };
        }
        case "switch":
          return this.switchStmt();
        case "return": {
          this.next();
          const e = this.tok.nl || this.isPunct("}") || this.isPunct(";") ? null : this.expr();
          if (e && !this.tok.nl && ASSIGN.has(this.tok.value)) {
            const op = this.next().value;
            const then: Stmt[] = [{ k: "assign", target: e, op, value: this.expr(), pos: tok.pos }, { k: "return", e: null, pos: tok.pos }];
            return { k: "if", conds: [{ k: "expr", e: { k: "bool", v: true, pos: tok.pos } }], then, else: null, pos: tok.pos };
          }
          return { k: "return", e, pos: tok.pos };
        }
        case "break":
          this.next();
          return { k: "break", pos: tok.pos };
        case "continue":
          this.next();
          return { k: "continue", pos: tok.pos };
        case "fallthrough":
          this.next();
          return { k: "break", pos: tok.pos };
        case "do": {
          this.next();
          if (this.isKw("throws")) {
            this.next();
            if (this.isPunct("(")) this.skipBalanced("(", ")");
          }
          const body = this.block();
          const catches: Catch[] = [];
          while (this.isKw("catch")) {
            this.next();
            const group = [this.catchClause()];
            while (this.eat(",")) group.push(this.catchClause());
            const block = this.block();
            for (const c of group) catches.push({ ...c, body: block });
          }
          return { k: "do", body, catches, pos: tok.pos };
        }
        case "throw":
          this.next();
          return { k: "throw", e: this.expr(), pos: tok.pos };
        case "defer":
          this.next();
          return { k: "defer", body: this.block(), pos: tok.pos };
        case "func": {
          const m = this.method(false);
          return {
            k: "decl",
            names: [m.name],
            init: null,
            type: null,
            pos: m.pos,
            fn: m,
          };
        }
      }
    }
    const e = this.expr();
    if ((this.kindIs("op") || this.kindIs("punct")) && ASSIGN.has(this.tok.value)) {
      const op = this.next().value;
      const value = this.expr();
      return { k: "assign", target: e, op, value, pos: tok.pos };
    }
    return { k: "expr", e, pos: tok.pos, end: this.t[this.i - 1]?.end ?? tok.end, file: this.fileId };
  }

  private catchClause(): Catch {
    const out: Catch = { name: null, type: null, pattern: null, body: [] };
    if (this.isPunct("{")) return out;
    if (this.isKw("is")) {
      this.next();
      out.type = this.castType();
      return out;
    }
    const bound = this.isKw("let") || this.isKw("var");
    if (bound) this.next();
    if (bound && this.kindIs("id") && ["as", "{", "where"].includes(this.peek().value)) {
      out.name = this.ident();
      if (this.isKw("as")) {
        this.next();
        out.type = this.castType();
      }
    } else out.pattern = this.expr(true);
    if (this.isKw("where")) {
      this.next();
      this.expr(true);
    }
    return out;
  }

  private switchStmt(): Stmt {
    const tok = this.next();
    const subject = this.expr(true);
    this.expect("{");
    const cases: SwitchCase[] = [];
    while (!this.isPunct("}") && !this.atEnd()) {
      let patterns: Expr[] | null;
      const guards: (Expr | null)[] = [];
      while (this.kindIs("attr")) this.next();
      if (this.isKw("default")) {
        this.next();
        patterns = null;
      } else {
        if (!this.isKw("case")) throw new SyntaxError("Expected 'case'", this.tok.pos);
        this.next();
        patterns = [];
        do {
          if (this.isKw("let") || this.isKw("var")) this.next();
          if (this.isKw("is")) {
            const at = this.next().pos;
            patterns.push({ k: "call", callee: { k: "id", name: "__type", pos: at }, args: [{ label: null, value: { k: "str", parts: [this.castType()], pos: at } }], trailing: [], pos: at });
          } else patterns.push(this.expr(true));
          if (this.isKw("where")) {
            this.next();
            guards.push(this.expr(true));
          } else guards.push(null);
        } while (this.eat(","));
      }
      this.expect(":");
      const body: Stmt[] = [];
      while (!this.isKw("case") && !this.isKw("default") && !this.isPunct("}") && !this.atEnd() && !(this.kindIs("attr") && this.peek().value === "default")) {
        if (this.eat(";")) continue;
        const before = this.i;
        body.push(this.stmt());
        if (this.i === before) this.next();
      }
      cases.push({ patterns, guards, body });
    }
    this.expect("}");
    return { k: "switch", subject, cases, pos: tok.pos };
  }

  private conds(): Cond[] {
    const out: Cond[] = [];
    do {
      if (this.isKw("let") || this.isKw("var")) {
        this.next();
        if (this.isPunct("(")) {
          const at = this.tok.pos;
          const parts = this.primary(true);
          this.expect("=");
          out.push({ k: "case", pattern: { k: "call", callee: { k: "member", base: null, name: "some", pos: at }, args: [{ label: null, value: parts }], trailing: [], pos: at }, e: this.expr(true) });
          continue;
        }
        const name = this.ident();
        if (this.eat(":")) this.typeText((t) => t.value === "=" || t.value === "," || t.value === "{");
        const e: Expr = this.eat("=") ? this.expr(true) : { k: "id", name, pos: this.tok.pos };
        out.push({ k: "let", name, e });
      } else if (this.isKw("case")) {
        this.next();
        const bound = this.isKw("let") || this.isKw("var");
        if (bound) this.next();
        const some = bound && this.kindIs("id") && this.peek().value === "?" ? this.tok : null;
        const named = this.expr(true);
        const pattern: Expr = some ? { k: "call", callee: { k: "member", base: null, name: "some", pos: some.pos }, args: [{ label: null, value: named }], trailing: [], pos: some.pos } : named;
        this.expect("=");
        out.push({ k: "case", pattern, e: this.expr(true) });
      } else out.push({ k: "expr", e: this.expr(true) });
    } while (this.eat(","));
    return out;
  }

  expr(noTrailing = false): Expr {
    return this.nest(() => this.exprBody(noTrailing));
  }

  private exprBody(noTrailing: boolean): Expr {
    const c = this.binary(0, noTrailing);
    if (this.is("?", "op") && this.tok.space) {
      this.next();
      const a = this.expr(noTrailing);
      this.expect(":");
      const b = this.expr(noTrailing);
      return { k: "tern", c, a, b, pos: c.pos };
    }
    return c;
  }

  private binary(min: number, noTrailing: boolean): Expr {
    let left = this.unary(noTrailing);
    for (;;) {
      const tok = this.tok;
      if (tok.kind === "id" && (tok.value === "as" || tok.value === "is")) {
        this.next();
        const conditional = this.is("?");
        if (conditional || this.is("!")) this.next();
        const type = this.castType();
        const check = tok.value === "is" ? "__is" : conditional ? "__cast" : null;
        if (check) left = { k: "call", callee: { k: "id", name: check, pos: tok.pos }, args: [{ label: null, value: left }, { label: null, value: { k: "str", parts: [type], pos: tok.pos } }], trailing: [], pos: tok.pos };
        continue;
      }
      if (tok.kind !== "op") break;
      const prec = BINARY[tok.value];
      if (prec === undefined || prec < min) break;
      if (tok.nl && !this.peek().space && !this.peek().nl) break;
      this.next();
      if (tok.value === "..." && (this.isPunct(")") || this.isPunct("]") || this.isPunct(",") || this.isPunct(":") || this.isPunct("{") || this.atEnd() || this.tok.nl)) {
        left = { k: "bin", op: "...", l: left, r: { k: "num", v: Infinity, float: false, pos: tok.pos }, pos: tok.pos };
        continue;
      }
      const right = this.binary(prec + 1, noTrailing);
      left = { k: "bin", op: tok.value, l: left, r: right, pos: tok.pos };
    }
    return left;
  }

  private skipGenericArgs() {
    const save = this.i;
    let depth = 0;
    while (!this.atEnd()) {
      const v = this.tok.value;
      if (v === "<") depth++;
      else if (v === ">") depth--;
      else if (v === ">>") depth -= 2;
      else if (!(this.kindIs("id") || [",", ".", "[", "]", "?", ":", "(", ")", "&"].includes(v))) break;
      this.next();
      if (depth <= 0) {
        if (depth === 0 && (this.isPunct("(") || this.isPunct(".") || this.isPunct("{") || this.isPunct(")") || this.isPunct(","))) return;
        break;
      }
    }
    this.i = save;
  }

  private functionType(): boolean {
    let i = 0;
    while (["async", "throws"].includes(this.peek(i).value)) i++;
    if (this.peek(i).value !== "->") return false;
    for (; i >= 0; i--) this.next();
    this.castType();
    return true;
  }

  private castType(): string {
    const start = this.tok.pos;
    let end = start;
    if (this.isPunct("[") || this.isPunct("(")) {
      const open = this.tok.value;
      this.skipBalanced(open, open === "[" ? "]" : ")");
      end = this.t[this.i - 1].end;
    } else {
      if (this.isKw("any") || this.isKw("some")) this.next();
      end = this.next().end;
      while (this.isPunct(".") && this.peek().kind === "id") {
        this.next();
        end = this.next().end;
      }
      if (this.tok.value === "<" && !this.tok.space) {
        this.skipBalanced("<", ">");
        end = this.t[this.i - 1].end;
      }
    }
    while ((this.is("?") || this.is("!")) && !this.tok.space) end = this.next().end;
    return this.src.slice(start, end);
  }

  private unary(noTrailing: boolean): Expr {
    return this.nest(() => this.unaryBody(noTrailing));
  }

  private unaryBody(noTrailing: boolean): Expr {
    const tok = this.tok;
    if (tok.kind === "op" && BINARY[tok.value] !== undefined && (this.peek().value === ")" || this.peek().value === ",")) {
      this.next();
      return { k: "id", name: tok.value, pos: tok.pos };
    }
    if (tok.kind === "op" && ["!", "-", "+", "~", "&", "...", "..<"].includes(tok.value)) {
      this.next();
      const e = this.unary(noTrailing);
      if (tok.value === "&" || tok.value === "+") return e;
      if (tok.value === "..." || tok.value === "..<") return { k: "bin", op: tok.value, l: { k: "num", v: -Infinity, float: false, pos: tok.pos }, r: e, pos: tok.pos };
      return { k: "un", op: tok.value, e, pos: tok.pos };
    }
    if (this.isKw("try") || this.isKw("await")) {
      this.next();
      const soft = tok.value === "try" && this.is("?");
      const force = tok.value === "try" && this.is("!");
      if (soft || force) this.next();
      const e = this.unary(noTrailing);
      return soft || force ? { k: "try", force, e, pos: tok.pos } : e;
    }
    return this.postfix(this.primary(noTrailing), noTrailing);
  }

  private primary(noTrailing: boolean): Expr {
    const tok = this.tok;
    switch (tok.kind) {
      case "num": {
        this.next();
        const v = tok.value.startsWith("0x")
          ? parseInt(tok.value.slice(2), 16)
          : tok.value.startsWith("0b")
            ? parseInt(tok.value.slice(2), 2)
            : tok.value.startsWith("0o")
              ? parseInt(tok.value.slice(2), 8)
              : Number(tok.value);
        return { k: "num", v, float: !!tok.float, pos: tok.pos };
      }
      case "str":
        this.next();
        return this.stringExpr(tok);
      case "pound": {
        this.next();
        if (tok.value === "Predicate") {
          if (this.tok.value === "<") this.skipBalanced("<", ">");
          if (this.isPunct("{")) return this.closure();
        }
        if (this.isPunct("(")) this.skipBalanced("(", ")");
        return { k: "nil", pos: tok.pos };
      }
      case "id": {
        if (tok.value === "true" || tok.value === "false") {
          this.next();
          return { k: "bool", v: tok.value === "true", pos: tok.pos };
        }
        if (tok.value === "nil") {
          this.next();
          return { k: "nil", pos: tok.pos };
        }
        if (tok.value === "if" || tok.value === "switch") return this.ifExpr();
        this.next();
        if (/^[A-Z]/.test(tok.value) && this.tok.value === "<" && !this.tok.space) {
          const inner = this.peek();
          this.skipGenericArgs();
          if (tok.value === "FetchDescriptor" || tok.value === "Query") return { k: "id", name: tok.value, pos: tok.pos, of: inner.value };
        }
        return { k: "id", name: tok.value, pos: tok.pos };
      }
      case "punct": {
        if (tok.value === ".") {
          this.next();
          const name = this.kindIs("id") || this.kindIs("num") ? this.next().value : "";
          return { k: "member", base: null, name, pos: tok.pos };
        }
        if (tok.value === "(") {
          const args = this.args();
          if (this.functionType()) return { k: "id", name: "Any", pos: tok.pos };
          if (args.length === 1 && args[0].label === null) return args[0].value;
          return { k: "tuple", items: args, pos: tok.pos };
        }
        if (tok.value === "[") return this.arrayExpr();
        if (tok.value === "{") return this.closure();
        if (tok.value === "\\") {
          this.next();
          const path: string[] = [];
          if (this.kindIs("id")) path.push("@" + this.next().value);
          while (this.isPunct(".") || this.is("?")) {
            this.next();
            if (this.kindIs("id") || this.kindIs("num")) path.push(this.next().value);
          }
          return { k: "keypath", path, pos: tok.pos };
        }
        break;
      }
    }
    if (tok.kind === "op" && BINARY[tok.value] !== undefined && (this.peek().value === ")" || this.peek().value === ",")) {
      this.next();
      return { k: "id", name: tok.value, pos: tok.pos };
    }
    if (tok.kind === "attr") {
      this.next();
      return this.primary(noTrailing);
    }
    throw new SyntaxError(tok.kind === "eof" ? "Unexpected end of file" : `Unexpected '${tok.value}'`, tok.pos);
  }

  private ifExpr(): Expr {
    const tok = this.tok;
    if (tok.value === "switch") {
      const s = this.switchStmt();
      return { k: "ifexpr", conds: [{ k: "expr", e: { k: "bool", v: true, pos: tok.pos } }], a: [s], b: null, pos: tok.pos };
    }
    this.next();
    const conds = this.conds();
    const a = this.block();
    let b: Stmt[] | null = null;
    if (this.isKw("else")) {
      this.next();
      b = this.isKw("if") ? [{ k: "expr", e: this.ifExpr(), pos: this.tok.pos }] : this.block();
    }
    return { k: "ifexpr", conds, a, b, pos: tok.pos };
  }

  private stringExpr(tok: Token): StrExpr {
    const parts: StrExpr["parts"] = [];
    for (const p of tok.parts ?? []) {
      if (typeof p === "string") {
        parts.push(p);
        continue;
      }
      parts.push(this.interpolation(p));
    }
    return { k: "str", parts, pos: tok.pos };
  }

  private interpolation(chunk: StrChunk): { e: Expr; fmt: string | null; style?: Expr } {
    const sub = new Parser(lex(this.src.slice(chunk.pos, chunk.pos + chunk.code.length), chunk.pos), this.src, this.fileId, this.depth);
    const value = sub.expr();
    let fmt: string | null = null;
    let style: Expr | undefined;
    while (sub.eat(",")) {
      const label = sub.tok.kind === "id" && sub.peek().value === ":" ? sub.ident() : null;
      if (label) sub.expect(":");
      const arg = sub.expr();
      if (label === "specifier" && arg.k === "str") fmt = arg.parts.filter((x) => typeof x === "string").join("");
      if (label === "format" || label === "style") style = arg;
    }
    return style ? { e: value, fmt, style } : { e: value, fmt };
  }

  private arrayExpr(): Expr {
    const tok = this.expect("[");
    if (this.eat(":")) {
      this.expect("]");
      return { k: "dict", entries: [], pos: tok.pos };
    }
    const items: Expr[] = [];
    const entries: [Expr, Expr][] = [];
    while (!this.isPunct("]") && !this.atEnd()) {
      const e = this.expr();
      if (this.eat(":")) entries.push([e, this.expr()]);
      else items.push(e);
      if (!this.eat(",")) break;
    }
    this.expect("]");
    if (entries.length) return { k: "dict", entries, pos: tok.pos };
    return { k: "array", items, pos: tok.pos };
  }

  private closure(): Closure {
    const tok = this.expect("{");
    const params = this.closureParams();
    const body = this.stmts();
    this.expect("}");
    return { k: "closure", params, body, pos: tok.pos };
  }

  private closureParams(): string[] {
    const save = this.i;
    const params: string[] = [];
    while (this.kindIs("attr")) this.next();
    if (this.isPunct("[")) this.skipBalanced("[", "]");
    if (this.isPunct("(")) {
      this.next();
      while (!this.isPunct(")") && !this.atEnd()) {
        if (!this.kindIs("id")) {
          this.i = save;
          return [];
        }
        params.push(this.next().value);
        if (this.eat(":")) this.typeText((t) => t.value === "," || t.value === ")");
        if (!this.eat(",")) break;
      }
      if (!this.eat(")")) {
        this.i = save;
        return [];
      }
    } else {
      while (this.kindIs("id") && this.tok.value !== "in") {
        params.push(this.next().value);
        if (!this.eat(",")) break;
      }
    }
    if (this.eat("->")) this.typeText((t) => t.value === "in");
    if (this.isKw("in") && (params.length || this.i > save)) {
      this.next();
      return params;
    }
    this.i = save;
    return [];
  }

  private args(): Arg[] {
    this.expect("(");
    const out: Arg[] = [];
    while (!this.isPunct(")") && !this.atEnd()) {
      let label: string | null = null;
      if (this.kindIs("id") && this.peek().kind === "punct" && this.peek().value === ":") {
        label = this.next().value;
        this.next();
      }
      if (this.isKw("let") || this.isKw("var")) this.next();
      const ref = this.is("&", "op");
      const value = this.expr();
      out.push(ref ? { label, value, ref } : { label, value });
      if (!this.eat(",")) break;
    }
    this.expect(")");
    return out;
  }

  private postfix(e: Expr, noTrailing: boolean): Expr {
    for (;;) {
      const tok = this.tok;
      if (tok.kind === "punct" && tok.value === ".") {
        this.next();
        if (!this.kindIs("id") && !this.kindIs("num")) throw new SyntaxError("Expected a member name", this.tok.pos);
        const name = this.next().value;
        e = { k: "member", base: e, name, pos: tok.pos };
        continue;
      }
      if (tok.kind === "punct" && tok.value === "(" && !tok.nl) {
        if ((e.k === "id" || e.k === "member") && this.compoundName()) {
          this.skipBalanced("(", ")");
          continue;
        }
        const args = this.args();
        if (e.k === "id" && e.of) args.push({ label: "__of", value: { k: "str", parts: [e.of], pos: e.pos } });
        e = { k: "call", callee: e, args, trailing: [], pos: e.pos };
        e = this.trailing(e, noTrailing);
        continue;
      }
      if (tok.kind === "punct" && tok.value === "[" && !tok.space) {
        this.next();
        const args: Arg[] = [];
        while (!this.isPunct("]") && !this.atEnd()) {
          let label: string | null = null;
          if (this.kindIs("id") && this.peek().value === ":") {
            label = this.next().value;
            this.next();
          }
          args.push({ label, value: this.expr() });
          if (!this.eat(",")) break;
        }
        this.expect("]");
        e = { k: "sub", base: e, args, pos: tok.pos };
        continue;
      }
      if (tok.kind === "punct" && tok.value === "{" && !tok.nl && !noTrailing && !this.observerAhead()) {
        e = this.trailing({ k: "call", callee: e, args: [], trailing: [], pos: e.pos }, noTrailing);
        continue;
      }
      if (tok.kind === "op" && (tok.value === "!" || tok.value === "?") && !tok.space) {
        this.next();
        continue;
      }
      break;
    }
    return e;
  }

  private trailing(call: Extract<Expr, { k: "call" }>, noTrailing: boolean): Expr {
    if (noTrailing) return call;
    if (this.isPunct("{") && !this.tok.nl && !this.observerAhead()) {
      call.trailing.push({ label: null, fn: this.closure() });
      while (this.kindIs("id") && this.peek().value === ":" && this.peek(2).value === "{" && !this.peek(2).nl) {
        const label = this.next().value;
        this.next();
        call.trailing.push({ label, fn: this.closure() });
      }
    }
    return call;
  }
}

export interface ParseResult {
  ast: FileAST;
  errors: { message: string; pos: number }[];
}

export function parseSwift(src: string, file?: string, platform: Platform = "iOS"): ParseResult {
  const errors: SyntaxError[] = [];
  let tokens: Token[];
  try {
    tokens = applyDirectives(lex(src), platform);
  } catch (e) {
    if (e instanceof SyntaxError) {
      return { ast: emptyAST(), errors: [{ message: e.message, pos: e.pos }] };
    }
    throw e;
  }
  const parser = new Parser(tokens, src, file);
  const ast = parser.file();
  errors.push(...parser.errors);
  return { ast, errors: errors.map((e) => ({ message: e.message, pos: e.pos })) };
}
