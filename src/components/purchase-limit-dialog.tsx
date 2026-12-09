import { AlertTriangleIcon, Loader2Icon } from "lucide-react";
import type { PurchaseLimitErrorBody, PurchaseRuleViolation } from "@shared/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ApiError } from "@/lib/api";
import { formatVnd } from "@/lib/format";

export function extractPurchaseLimitViolation(err: unknown): PurchaseRuleViolation | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const body = err.data as Partial<PurchaseLimitErrorBody> | null | undefined;
  if (!body || body.code !== "PURCHASE_LIMIT_EXCEEDED") return null;
  if (body.ruleViolation) return body.ruleViolation;
  return {
    message: err.message,
    hasBox: false,
    limits: { maxQuantity: 0, maxValue: 0 },
    existingQuantity: 0,
    existingValue: 0,
    incomingQuantity: 0,
    incomingValue: 0,
    totalQuantity: 0,
    totalValue: 0,
    exceededQuantity: false,
    exceededValue: true,
  };
}

interface PurchaseLimitDialogProps {
  violation: PurchaseRuleViolation | null;
  onClose: () => void;
  onConfirmOverride: () => unknown;
  pending?: boolean;
}

export function PurchaseLimitDialog({ violation, onClose, onConfirmOverride, pending = false }: PurchaseLimitDialogProps) {
  return (
    <Dialog open={violation !== null} onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="admin-shell sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-extrabold text-foreground">
            <AlertTriangleIcon className="size-5 shrink-0 text-warning" />
            <span>Vượt giới hạn mua hàng</span>
          </DialogTitle>
          <DialogDescription className="text-sm font-medium text-muted-foreground">
            Đơn này vượt rule mua hàng của đợt. Bạn có chắc muốn lưu ngoại lệ không?
          </DialogDescription>
        </DialogHeader>

        {violation && (
          <div className="flex flex-col gap-2 rounded-xl border border-warning/60 bg-warning/15 p-3 text-sm text-foreground">
            <p className="font-bold">{violation.message}</p>
            {violation.limits.maxValue > 0 && (
              <dl className="flex flex-col gap-1 border-t border-warning/30 pt-2 text-xs font-medium text-foreground/90">
                {(violation.existingQuantity > 0 || violation.existingValue > 0) && (
                  <div className="flex justify-between gap-2">
                    <dt>Đã đặt các đơn khác:</dt>
                    <dd className="font-bold tabular-nums">
                      {violation.existingQuantity} món · {formatVnd(violation.existingValue)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt>Đơn hiện tại:</dt>
                  <dd className="font-bold tabular-nums">
                    {violation.incomingQuantity} món · {formatVnd(violation.incomingValue)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 font-extrabold text-destructive">
                  <dt>Tổng cộng / Giới hạn:</dt>
                  <dd className="tabular-nums">
                    {violation.limits.maxQuantity > 0
                      ? `${violation.totalQuantity}/${violation.limits.maxQuantity} món · `
                      : `${violation.totalQuantity} món · `}
                    {formatVnd(violation.totalValue)}/
                    {formatVnd(violation.limits.maxValue)}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Quay lại
          </Button>
          <Button type="button" disabled={pending} onClick={() => void onConfirmOverride()}>
            {pending && <Loader2Icon className="animate-spin" />}
            Vẫn lưu
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
