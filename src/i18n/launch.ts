import { defaultLocale } from "./messages";
export function label(en: string, ko: string, ja: string) {
  return { en, ko, ja }[defaultLocale];
}
export const listenLabel = label("Listen as a guest", "가입 없이 듣기", "ゲストで聴く");
