import cssText from "./style.css?raw";

export function pipSupported() {
  return typeof window !== "undefined" && "documentPictureInPicture" in window;
}

export function pipWindow() {
  if (!pipSupported()) return null;
  return documentPictureInPicture.window || null;
}

export async function openPip(node) {
  const pipWin = await documentPictureInPicture.requestWindow({
    width: 820,
    height: 320,
  });
  const doc = pipWin.document;
  doc.documentElement.lang = document.documentElement.lang;
  doc.title = document.title;
  const style = doc.createElement("style");
  style.textContent = cssText;
  doc.head.append(style);
  doc.body.classList.add("pip-body");
  doc.body.append(node);
  return pipWin;
}
