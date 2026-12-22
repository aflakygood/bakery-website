import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Instagram } from "lucide-react";
import logoIcon from "@/assets/logo-icon-v2.png";
import { useDropPhase } from "@/lib/useDropPhase";

export default function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const phase = useDropPhase();
  const preorderClosed = phase === "ended" || phase === "closed";

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const icon = "inline-flex text-primary transition-opacity hover:opacity-60";

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled ? "bg-background/85 backdrop-blur-md shadow-[0_1px_0_hsl(var(--primary)/0.08)]" : "bg-transparent"
      }`}
    >
      <nav className="relative mx-auto flex max-w-[1400px] items-center justify-between px-5 py-4 md:px-10 md:py-5">
        <a href="#top" className="flex shrink-0 items-center gap-2" aria-label="a flaky good.">
          <img src={logoIcon} alt="a flaky good." className="h-11 w-11 md:h-12 md:w-12" />
        </a>
        <div className="flex items-center gap-7">
          <div className="flex items-center gap-2.5">
            {(phase === "open" || preorderClosed) && (
              <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-mono text-[11px] lowercase tracking-brand ${phase === "open" ? "bg-primary text-primary-foreground" : "bg-gray-200 text-primary"}`}>
                <span aria-hidden="true" className={`rounded-full ${phase === "open" ? "h-2 w-2 animate-pulse bg-primary-foreground" : "h-1.5 w-1.5 bg-primary opacity-40"}`} />
                {phase === "open" ? "open" : "closed"}
              </span>
            )}
            <Link to="/preorder"
              className="rounded-[6px] border border-primary bg-primary px-4 py-2 font-mono text-[14px] lowercase tracking-brand text-white transition-colors hover:bg-[hsl(var(--green-deep))] md:px-5 md:py-2.5 md:text-[15px]">
              {preorderClosed ? "view menu" : "preorder"}
            </Link>
          </div>
          <a href="https://www.instagram.com/aflakygood/" target="_blank" rel="noopener noreferrer" aria-label="Instagram" className={icon}>
            <Instagram className="h-5 w-5" />
          </a>
        </div>
      </nav>
    </header>
  );
}
