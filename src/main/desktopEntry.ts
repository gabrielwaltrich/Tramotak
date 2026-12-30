/** Atalho de início automático do Linux (`~/.config/autostart`). O `Exec` segue as aspas da especificação. */
export function desktopEntry(exec: string): string {
  const quoted = exec.replace(/["`$\\]/g, '\\\\$&').replaceAll('%', '%%')
  return `[Desktop Entry]\nType=Application\nName=Tramotak\nExec="${quoted}"\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`
}
