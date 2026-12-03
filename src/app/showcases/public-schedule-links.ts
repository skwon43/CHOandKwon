export function publicPerformanceHref(publicId: string) {
  return `/showcases/performances/${encodeURIComponent(publicId)}`;
}

export function publicEditionHref(publicId: string) {
  return `/showcases/editions/${encodeURIComponent(publicId)}`;
}
