/** Passado pelo início automático quando o app deve abrir direto na bandeja. */
export const HIDDEN_FLAG = '--na-bandeja'

/** Atalho de início automático do Linux (`~/.config/autostart`). O `Exec` segue as aspas da especificação. */
export function desktopEntry(exec: string, hidden = false): string {
  const quoted = exec.replace(/["`$\\]/g, '\\\\$&').replaceAll('%', '%%')
  return `[Desktop Entry]\nType=Application\nName=Tramotak\nExec="${quoted}"${hidden ? ` ${HIDDEN_FLAG}` : ''}\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`
}
