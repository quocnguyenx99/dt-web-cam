import { useSyncExternalStore } from "react";
import type { CampaignWithCounts } from "@shared/types";
import { useCampaigns } from "./queries";

/** Đợt đang làm việc trong admin, nhớ trên máy này. */
const KEY = "admin.campaignId";
const listeners = new Set<() => void>();

function read(): number | null {
  try {
    return Number(localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
}

export function setCurrentCampaignId(id: number) {
  try {
    localStorage.setItem(KEY, String(id));
  } catch {
    // trình duyệt chặn lưu: vẫn đổi trong phiên này
  }
  memory = id;
  for (const l of listeners) l();
}

let memory: number | null = read();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Đợt đã chọn; chưa chọn (hoặc đợt đã bị xoá) thì lấy đợt mới nhất. */
export function useCurrentCampaign(): { campaign: CampaignWithCounts | undefined; campaigns: CampaignWithCounts[]; isPending: boolean } {
  const selected = useSyncExternalStore(subscribe, () => memory);
  const { data, isPending } = useCampaigns();
  const campaigns = data ?? [];
  const campaign = campaigns.find((c) => c.id === selected) ?? campaigns[0];
  return { campaign, campaigns, isPending };
}
