import { display } from "@/app/components/displayFont";
import { BrandLink } from "@/app/components/SiteHeader";
import { Object3D, StageProvider } from "@/app/components/three/StageProvider";
import "@/app/components/site.css";

/**
 * The landing page's blue with the CBT computer (AuthCard) on it. Used by
 * sign-in, sign-up and the pages before a mock exam. `art` puts the 3D logo and
 * exam things beside the computer on wide screens.
 */
export function ExamScreen({ art = false, children }: { art?: boolean; children: React.ReactNode }) {
  return (
    // The stage looks for objects once, when it mounts. The key starts it again if the art arrives later.
    <StageProvider
      key={art ? "art" : "plain"}
      className={`${display.variable} relative isolate min-h-svh overflow-hidden bg-brand-600 text-white`}
    >
      <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(60rem_44rem_at_25%_55%,#4fadf9,transparent_70%)] opacity-70" />
      <div className="mx-auto flex min-h-svh w-full max-w-6xl flex-col px-4 pb-14 pt-5 md:px-6">
        <BrandLink tone="dark" className="self-start text-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white" />
        <div className={`grid flex-1 items-center gap-10 pt-6 ${art ? "lg:grid-cols-[1fr_29rem] lg:gap-16" : ""}`}>
          {art && (
            <div aria-hidden className="relative mx-auto hidden h-96 w-full max-w-md lg:block">
              <Object3D name="logo" eager className="mx-auto mt-14 w-60 cursor-pointer" />
              <Object3D name="star" eager className="absolute left-6 top-6 w-20 cursor-pointer" />
              <Object3D name="timer" eager className="absolute right-2 top-28 w-24 cursor-pointer" />
              <Object3D name="key-a" eager className="absolute bottom-6 left-2 w-24" />
            </div>
          )}
          {children}
        </div>
      </div>
    </StageProvider>
  );
}
