import Link from "next/link";
import { ArrowRight, CircleGauge, ShieldCheck } from "lucide-react";

import { APP_DESCRIPTION, APP_NAME } from "@/lib/constants";

export default function Home() {
  return (
    <main className="relative flex min-h-screen items-center overflow-hidden px-5 py-12 sm:px-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-neutral-500 to-transparent"
      />
      <div
        aria-hidden="true"
        className="absolute -top-24 -right-24 size-80 rounded-full border border-neutral-300/60 sm:size-125"
      />
      <div
        aria-hidden="true"
        className="absolute top-8 -right-10 size-48 rounded-full border border-neutral-300/40 sm:size-80"
      />

      <section className="relative mx-auto w-full max-w-6xl">
        <div className="mb-12 flex items-center gap-3 text-sm text-neutral-600">
          <span className="flex size-9 items-center justify-center rounded-full border border-neutral-300 bg-white shadow-sm">
            <CircleGauge aria-hidden="true" className="size-4" />
          </span>
          <span className="font-medium tracking-wide">{APP_NAME}</span>
        </div>

        <div className="max-w-3xl">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-neutral-300 bg-white/80 px-3 py-1.5 text-xs font-medium text-neutral-600 shadow-sm backdrop-blur">
            <span className="size-1.5 rounded-full bg-neutral-500" />
            系统正在初始化
          </div>

          <h1 className="text-4xl leading-tight font-semibold tracking-tight text-neutral-950 sm:text-6xl lg:text-7xl">
            家庭车辆管理系统
          </h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-neutral-600 sm:text-lg">
            {APP_DESCRIPTION}
            。可靠地沉淀车辆全生命周期信息，为家庭日常用车建立清晰、稳妥的管理基础。
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-neutral-900 px-5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 focus-visible:outline-none"
              href="/login"
            >
              进入登录界面
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <div className="inline-flex items-center justify-center gap-2 px-2 text-sm text-neutral-500 sm:justify-start">
              <ShieldCheck aria-hidden="true" className="size-4" />
              仅供家庭内部使用
            </div>
          </div>
        </div>

        <div className="mt-20 border-t border-neutral-300 pt-5 text-xs tracking-widest text-neutral-400 uppercase">
          Private vehicle lifecycle management
        </div>
      </section>
    </main>
  );
}
