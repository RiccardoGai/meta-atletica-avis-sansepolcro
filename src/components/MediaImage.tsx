/** Images live at temporary signed addresses, so the Next.js optimizer would only get in the way. */
export function MediaImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} draggable={false} className={className} />
}
