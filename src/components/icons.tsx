import type { ImgHTMLAttributes, SVGProps } from "react";

/**
 * Brand marks. `Icons.logo` keeps its old name/signature so existing callers
 * (`<Icons.logo className="h-12 w-12" />`) get the Blink "B" mark.
 */
export const Icons = {
  logo: ({ className }: SVGProps<SVGSVGElement>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/icon.png" alt="Blink POS" className={className} draggable={false} />
  ),
};

/** The full Blink wordmark (public/blink-logo.png, 392x108). */
export function BlinkWordmark({
  className,
  ...props
}: Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "alt">) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/blink-logo.png"
      alt="Blink"
      width={392}
      height={108}
      className={className}
      draggable={false}
      {...props}
    />
  );
}
