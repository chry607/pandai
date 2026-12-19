import Image from "next/image";
import lockup from "@/public/brand/pandai-lockup.png";

/** The PandAI lockup (panda + wordmark), cut from web/public/logo.png with its background removed. */
export function PandaiLogo({
  className,
  priority,
}: {
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src={lockup}
      alt="PandAI"
      className={className}
      preload={priority}
      sizes="320px"
    />
  );
}
