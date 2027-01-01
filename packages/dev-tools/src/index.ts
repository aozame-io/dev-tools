/** 設定（dev-tools.config.ts）を書くための型 */
export type {
  Architecture,
  Browser,
  Folders,
  Forbidden,
  Layers,
  Only,
  Place,
} from './architecture/types';
export type { DevToolsConfig } from './config';
export type { ConventionRule, Conventions } from './conventions/types';
export type { Coverage } from './coverage';
export type { CssException, CssModules } from './cssModules';
export type { Move } from './move/move';
export type { Rust } from './rust';
/** 厳しい clippy の決まりの一覧。`dev-tools rust` が見ない所（ほかの OS 向けなど）を、自分で cargo clippy にかけるとき */
export { STRICT_LINTS } from './rust/lints';
