export function saveFile(file: Blob, name: string) {
  const href = URL.createObjectURL(file);
  const el = document.createElement("a");
  el.href = href;
  el.download = name;
  el.click();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}
