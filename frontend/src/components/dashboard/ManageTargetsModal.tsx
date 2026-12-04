"use client";

import { BACKEND_URL } from "@/config";
import { Trash, X } from "lucide-react";

import type { TargetDefinition } from "@/components/dashboard/targetTypes";

/**
 * Target Management Portal. Extracted from page.tsx during the Stage 3B
 * dashboard modularization; presentational only. The page keeps ownership
 * of the definitions list and of the delete request.
 *
 * Known carried warning: the thumbnail below is a plain <img>, which keeps
 * the same pre-existing @next/next/no-img-element warning this markup had
 * in page.tsx; the repository-wide warning count is unchanged.
 */

interface ManageTargetsModalProps {
  open: boolean;
  targetDefinitions: TargetDefinition[];
  onClose: () => void;
  onDeleteTarget: (targetId: string) => void;
}

export default function ManageTargetsModal({
  open,
  targetDefinitions,
  onClose,
  onDeleteTarget,
}: ManageTargetsModalProps) {
  return (
    <>
      {/* Manage Targets Modal Overlay */}
      {open && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/75 backdrop-blur-md z-50 p-4">
          <div className="glass-panel max-w-2xl w-full max-h-[80vh] overflow-y-auto p-6 border-border-custom relative scrollbar-thin flex flex-col">
            <div className="flex justify-between items-center mb-6 pb-2 border-b border-divider-custom">
              <h3 className="text-base font-bold tracking-wider uppercase text-text-primary flex items-center gap-2">
                <Trash className="w-4.5 h-4.5 text-red-500" />
                Target Management Portal
              </h3>
              <button 
                onClick={() => onClose()}
                className="text-text-disabled hover:text-text-primary transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-2 scrollbar-thin">
              {(() => {
                const BUILTIN_IDS = new Set([
                  "figure_eleven", "figure_11", "fig11_47mm_tag",
                  "figure_11_47mm_tag", "real_figure_11",
                  "real_figure_11_with_47_mm_tags", "cutt_out_figure_11_47mm_tags",
                  "issf_10m_air_rifle", "50mm_tags_cutout",
                  "fig11_50mm_tags_with_cutt_out",
                  "bp_target_lab", "blueprint_outdoor_target", "bp_outdoor_target_001"
                ]);

                if (targetDefinitions.length === 0) {
                  return (
                    <div className="text-center py-8 text-xs text-text-disabled">
                      No target definitions found on server.
                    </div>
                  );
                }

                return targetDefinitions.map((target) => {
                  const isBuiltin = BUILTIN_IDS.has(target.id);
                  return (
                    <div 
                      key={target.id} 
                      className="flex justify-between items-center p-3 bg-black/35 rounded-lg border border-divider-custom hover:border-border-custom transition"
                    >
                      <div className="flex items-center gap-3">
                        {(target.thumbnail_url || target.preview_url) ? (
                          <img 
                            src={`${BACKEND_URL}${target.thumbnail_url || target.preview_url}`} 
                            alt={target.name} 
                            className="w-10 h-10 object-cover rounded border border-border-custom bg-black/40"
                          />
                        ) : (
                          <div className="w-10 h-10 bg-surface-secondary border border-border-custom rounded flex items-center justify-center">
                            <span className="text-[11px] text-text-disabled">NO IMG</span>
                          </div>
                        )}
                        <div>
                          <div className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                            {target.name}
                            {isBuiltin && (
                              <span className="text-[11px] px-1.5 py-0.5 bg-blue-900/40 text-blue-400 border border-blue-500/30 rounded uppercase tracking-wider">
                                Built-in
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-text-disabled">
                            ID: {target.id} • {target.width_mm}x{target.height_mm} mm
                          </div>
                        </div>
                      </div>

                      {isBuiltin ? (
                        <span className="text-[11px] text-text-disabled italic px-2">
                          Protected
                        </span>
                      ) : (
                        <button
                          onClick={() => onDeleteTarget(target.id)}
                          className="p-2 bg-red-950/20 hover:bg-red-900/40 border border-red-500/30 hover:border-red-500/50 rounded-lg text-error-val transition hover:scale-105 active:scale-95 flex items-center justify-center"
                          title="Delete this custom target definition"
                        >
                          <Trash className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                });
              })()}
            </div>

            <div className="flex justify-end gap-3 pt-4 mt-6 border-t border-divider-custom">
              <button
                type="button"
                onClick={() => onClose()}
                className="px-4 py-2 bg-surface-secondary border border-border-custom hover:bg-surface-secondary rounded text-xs text-text-secondary transition uppercase font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

    </>
  );
}
