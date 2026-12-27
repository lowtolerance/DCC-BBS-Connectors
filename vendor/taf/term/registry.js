// Only normalized identifiers cross the registry. Never copy a session ID,
// arbitrary environment, escape string or a raw version banner into a report.
export const clients = Object.freeze([
  ['syncterm','SyncTERM','classic',/^(?:syncterm|cterm)/i],
  ['netrunner','NetRunner','classic',/^netrunner/i],
  ['qodem','Qodem','classic',/^qodem/i],
  ['ansi','ANSI-BBS','classic',/^(?:ansi|pcansi|scoansi|bbs)/i],
  ['windows-terminal','Windows Terminal','modern',/^(?:ms-terminal|windows[ -]?terminal|windowsterminal\.exe)\b/i],
  ['kitty','Kitty','modern',/^(?:xterm-)?kitty\b/i],
  ['wezterm','WezTerm','modern',/^wezterm\b/i],
  ['iterm2','iTerm2','modern',/^iterm(?:2|\.app)?\b/i],
  ['ghostty','Ghostty','modern',/^(?:xterm-)?ghostty\b/i],
  ['alacritty','Alacritty','modern',/^alacritty\b/i],
  ['foot','foot','modern',/^foot\b/i],
  ['contour','Contour','modern',/^contour\b/i],
  ['vte','VTE','modern',/^(?:vte|gnome-terminal)\b/i],
  ['konsole','Konsole','modern',/^konsole\b/i],
  ['putty','PuTTY','vt',/^putty\b/i],
  ['xterm','xterm-compatible','vt',/^xterm\b/i],
  ['tmux','tmux','mux',/^tmux\b/i],
  ['screen','GNU Screen','mux',/^screen\b/i],
  ['dumb','Basic terminal','basic',/^(?:dumb|unknown|linux|cons25)\b/i],
  ['web','Web transport','virtual'],
  ['cells','Cell transport','virtual'],
  ['unknown','Unknown','unknown'],
].map(([id,name,family,pattern]) => Object.freeze({id,name,family,pattern:pattern && Object.freeze(pattern)})));

const byId = new Map(clients.map(c => [c.id,c]));
const clean = s => typeof s === 'string' && s.length <= 128 && /^[ -~]+$/.test(s) ? s : '';
const match = s => clients.find(c => c.pattern?.test(clean(s)))?.id;
export const identities = new WeakMap();

export function identity(id,source,version) {
  const {name,family} = byId.get(id);
  return Object.freeze({id,name,family,source,...(/^[0-9][0-9a-z.+_-]{0,31}$/i.test(clean(version)) ? {version} : {})});
}

export function identifyClient(term = '', env = {}) {
  const id = match(term);
  if (id && ['classic','basic','mux'].includes(byId.get(id).family)) return identity(id,'term');
  if (env.TMUX || env.STY) return identity(env.TMUX ? 'tmux' : 'screen','environment');
  const program = match(env.TERM_PROGRAM);
  if (program) return identity(program,'environment',env.TERM_PROGRAM_VERSION);
  if (id && id !== 'xterm') return identity(id,'term');
  for (const [key,name] of [['KITTY_WINDOW_ID','kitty'],['WEZTERM_PANE','wezterm'],
    ['WT_SESSION','windows-terminal'],['KONSOLE_VERSION','konsole'],['VTE_VERSION','vte']])
    if (env[key]) return identity(name,'environment');
  return id ? identity(id,'term') : identity('unknown','fallback');
}

export function versionIdentity(banner) {
  const id = match(banner);
  if (!id) return;
  const version = /[ (]v?([0-9][0-9a-z.+_-]{0,31})\)?$/i.exec(banner)?.[1];
  return identity(id,'xtversion',version);
}
