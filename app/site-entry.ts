export function isApplicationEntry(search: string, hash: string, sections: string[]): boolean {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ""));
  if (query.has("auth") || fragment.has("access_token") || fragment.has("error_code")) return true;
  const section = new URLSearchParams(`section=${hash.replace(/^#/, "")}`).get("section");
  return section !== null && sections.includes(section);
}
