import Link from "next/link";
import React from "react";
import { Ticket } from "lucide-react";
import {
  FaFacebook,
  FaInstagram,
  FaPlayCircle,
  FaWhatsapp,
} from "react-icons/fa";
import Image from "next/image";

export default function Header() {
  return (
    <header className="top-0 max flex h-16 items-center gap-4 border-b-primary-500 bg-dark-blue px-4 text-primary-400 md:h-24 md:px-6">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link href="/" className="flex shrink-0">
          <Image
            src="/logo_nome.png"
            alt="logo"
            width={100}
            height={80}
            priority
            className="h-auto w-[80px] md:w-[100px]"
            style={{ height: "auto" }}
          />
        </Link>
        <nav className="flex shrink-0 items-center sm:gap-0.5 md:gap-1">
          <Link
            href="/voucher"
            className="mr-1 inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary-400/30 bg-bg-blue/40 px-1.5 text-center text-[11px] font-semibold leading-tight text-primary-100 transition-colors hover:bg-bg-blue/70 hover:text-primary-50 sm:whitespace-nowrap sm:px-2.5 sm:text-xs md:h-10 md:px-3 md:text-sm"
          >
            <Ticket className="hidden h-3.5 w-3.5 shrink-0 sm:block md:h-4 md:w-4" />
            <span className="w-min sm:w-auto">Meus vouchers</span>
          </Link>
          <Link
            href="/video"
            prefetch={false}
            aria-label="Assistir ao vídeo"
            className="flex h-9 w-8 items-center justify-center rounded-lg p-2 text-current transition-colors hover:bg-bg-blue/20 sm:w-9 md:h-12 md:w-12"
          >
            <FaPlayCircle className="h-5 w-5" />
          </Link>
          <Link
            href={"https://www.facebook.com/C.Araras/?locale=pt_BR"}
            target="_blank"
            className="flex h-9 w-8 items-center justify-center rounded-lg p-2 text-current transition-colors hover:bg-bg-blue/20 sm:w-9 md:h-12 md:w-12"
          >
            <FaFacebook className="h-5 w-5" />
          </Link>
          <Link
            href={"https://www.instagram.com/cachoeiradasararasoficial/"}
            target="_blank"
            className="flex h-9 w-8 items-center justify-center rounded-lg p-2 text-current transition-colors hover:bg-bg-blue/20 sm:w-9 md:h-12 md:w-12"
          >
            <FaInstagram className="h-5 w-5" />
          </Link>
          <Link
            href="https://wa.me/556299251040?"
            target="_blank"
            className="flex h-9 w-8 items-center justify-center rounded-lg p-2 text-current transition-colors hover:bg-bg-blue/20 sm:w-9 md:h-12 md:w-12"
          >
            <FaWhatsapp className="h-5 w-5" />
          </Link>
        </nav>
      </div>
    </header>
  );
}
