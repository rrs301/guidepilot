import Image from "next/image";
import Link from "next/link";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen bg-white">
      {/* Left: form */}
      <div className="flex w-full flex-col px-6 py-6 sm:px-10 lg:w-1/2">
        <Link href="/" className="inline-flex w-fit" aria-label="GuidePilot home">
          <Image
            src="/guidepilot/brand/wordmark.svg"
            alt="GuidePilot"
            width={174}
            height={35}
            priority
          />
        </Link>
        <main className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[400px]">{children}</div>
        </main>
      </div>

      {/* Right: artwork */}
      <div className="relative hidden p-2 lg:block lg:w-1/2">
        <div className="relative h-full w-full overflow-hidden rounded-2xl">
          <Image
            src="/guidepilot/illustrations/auth-sky.png"
            alt="A blue paper plane flying above the clouds"
            fill
            priority
            sizes="50vw"
            className="object-cover"
          />
        </div>
      </div>
    </div>
  );
}
