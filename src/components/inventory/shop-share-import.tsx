"use client";

import { useState } from "react";
import { ClipboardPaste } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PURCHASE_CHANNEL_LABELS } from "@/lib/inventory-types";
import { parseShopShare, type ShopLinkResult } from "@/lib/shop-link";

/**
 * M12 e-commerce import: recognises pasted share text locally (nothing is
 * fetched) and fills the purchase form for the user to check.
 */
export function ShopShareImport({
  idPrefix,
  onApply,
}: {
  idPrefix: string;
  onApply: (result: ShopLinkResult) => void;
}) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ShopLinkResult | null>(null);

  function recognise() {
    const parsed = parseShopShare(text);
    setResult(parsed);
    if (parsed.channel || parsed.productUrl || parsed.shareCode) {
      onApply(parsed);
    }
  }

  return (
    <details className="border-border rounded-lg border p-3">
      <summary className="text-foreground cursor-pointer text-sm font-medium">
        粘贴商品分享文字自动填写（可选）
      </summary>
      <div className="mt-3 space-y-2">
        <label className="sr-only" htmlFor={`${idPrefix}-share`}>
          分享文字
        </label>
        <Textarea
          id={`${idPrefix}-share`}
          maxLength={2000}
          onChange={(event) => setText(event.target.value)}
          placeholder="例如：【淘宝】https://item.taobao.com/item.htm?id=… 「机油滤清器」"
          rows={3}
          value={text}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={text.trim().length === 0}
            onClick={recognise}
            size="sm"
            type="button"
            variant="outline"
          >
            <ClipboardPaste aria-hidden="true" className="size-4" />
            识别并填入
          </Button>
          <span className="text-muted-foreground text-xs">
            只在本机识别，系统不会打开链接；识别结果请核对。
          </span>
        </div>
        {result ? (
          <div className="text-sm" role="status">
            {result.channel || result.productUrl || result.shareCode ? (
              <p className="text-foreground">
                已填入：
                {[
                  result.channel
                    ? `渠道 ${PURCHASE_CHANNEL_LABELS[result.channel]}`
                    : null,
                  result.productUrl ? "商品链接" : null,
                  result.shareCode ? "口令" : null,
                  result.title ? `商品“${result.title}”（写入备注）` : null,
                ]
                  .filter(Boolean)
                  .join("、")}
              </p>
            ) : null}
            {result.warnings.map((warning) => (
              <p className="text-muted-foreground text-xs" key={warning}>
                {warning}
              </p>
            ))}
            {!result.productUrl && !result.shareCode ? (
              <p className="text-muted-foreground text-xs">
                也可以在{" "}
                <Link
                  className="text-primary hover:underline"
                  href="/dashboard/ai/drafts"
                >
                  AI 草稿
                </Link>{" "}
                里识别订单截图（需开启 AI）。
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </details>
  );
}
