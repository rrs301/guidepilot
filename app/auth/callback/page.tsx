import Image from "next/image";
import { SocialCallback } from "./social-callback";

export default function AuthCallbackPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <Image
        src="/guidepilot/brand/wordmark.svg"
        alt="GuidePilot"
        width={174}
        height={35}
        priority
      />
      <SocialCallback />
    </main>
  );
}
