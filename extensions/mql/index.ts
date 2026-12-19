export function launch(marker: string) {
  return "mql -p -t -v -endOfCommandChars " + marker + "\n";
}
