import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Edit3,
  Pause,
  Play,
  QrCode,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { CraftProfile, OrderProposal, SandboxRole, WhatsAppMessage } from '../types/sutra';

interface QuickAction {
  label: string;
  onClick: () => void;
  tone?: 'default' | 'danger' | 'accent';
}

interface WhatsAppSandboxColumnProps {
  role: SandboxRole;
  stepNumber: string;
  roleTitle: string;
  personName: string;
  personSub: string;
  phoneNumber: string;
  messages: WhatsAppMessage[];
  quickActions: QuickAction[];
  placeholder: string;
  onSendText: (text: string) => void;
  quickActionsDisabled?: boolean;
  isSendingMessage?: boolean;
  craft: CraftProfile;
  proposal: OrderProposal;
  computedFloor: number;
  computedWholesale: number;
  computedRetail: number;
  leaderDecision: 'none' | 'pending' | 'approved' | 'countered';
  onDispatchToLeader?: () => void;
  onApproveOrder?: () => void;
  onCounterOrder?: () => void;
  isPlayingVoice: boolean;
  activeVoiceId: string | null;
  onToggleVoice: (voiceId: string) => void;
}

const WAVE_HEIGHTS = [35, 70, 50, 90, 62, 100, 45, 78, 55, 88, 42, 68, 84, 52, 64];

const MiniQrSvg: React.FC<{ seed: string }> = ({ seed }) => {
  const cells: { x: number; y: number }[] = [];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  }
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const finder = (r < 3 && c < 3) || (r < 3 && c > 5) || (r > 5 && c < 3);
      if (finder || (r * 11 + c * 7 + hash) % 3 === 0) {
        cells.push({ x: c * 6, y: r * 6 });
      }
    }
  }
  return (
    <svg viewBox="0 0 54 54" className="w-12 h-12 bg-white p-1 rounded border border-[#E2DFD7] shrink-0" aria-label={`QR ${seed}`}>
      {cells.map((cell, i) => (
        <rect key={i} x={cell.x} y={cell.y} width={5} height={5} fill="#17191C" />
      ))}
    </svg>
  );
};

export const WhatsAppSandboxColumn: React.FC<WhatsAppSandboxColumnProps> = ({
  role,
  stepNumber,
  roleTitle,
  personName,
  personSub,
  phoneNumber,
  messages,
  quickActions,
  placeholder,
  onSendText,
  quickActionsDisabled = false,
  isSendingMessage = false,
  craft,
  proposal,
  computedFloor,
  computedWholesale,
  computedRetail,
  leaderDecision,
  onDispatchToLeader,
  onApproveOrder,
  onCounterOrder,
  isPlayingVoice,
  activeVoiceId,
  onToggleVoice,
}) => {
  const [draft, setDraft] = useState('');
  const [showDialect, setShowDialect] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef<number>(messages.length);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (messages.length > prevCountRef.current) {
      el.scrollTop = el.scrollHeight;
    } else if (messages.length < prevCountRef.current) {
      el.scrollTop = 0;
    }
    prevCountRef.current = messages.length;
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSendingMessage) return;
    if (!draft.trim()) return;
    onSendText(draft);
    setDraft('');
  };

  const voiceKey = `${role}-${craft.id}`;
  const voiceActive = isPlayingVoice && activeVoiceId === voiceKey;

  const initials = personName
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <section
      aria-label={`${roleTitle} WhatsApp Sandbox`}
      data-testid={`sandbox-${role}`}
      className="relative isolate flex flex-col h-full min-h-[580px] lg:min-h-0 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] overflow-hidden"
    >
      {/* Sandbox Role Strip */}
      <div className="relative z-10 px-4 py-2.5 bg-[#FFFFFF] border-b border-[#E2DFD7] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-xs font-medium text-[#5C6066] truncate">
            {stepNumber}. {roleTitle}
          </div>
          <div className="text-sm font-semibold text-[#17191C] truncate">{personName}</div>
        </div>
        <span className="text-[11px] font-mono-tabular text-[#5C6066] whitespace-nowrap shrink-0">
          {phoneNumber}
        </span>
      </div>

      {/* Authentic WhatsApp Chat Header */}
      <div className="relative z-10 px-4 py-2.5 bg-[#075E54] text-white flex items-center gap-3 shrink-0">
        <div className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center text-xs font-semibold shrink-0">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold leading-tight truncate">{personName}</div>
          <div className="text-[11px] text-white/80 truncate">{personSub}</div>
        </div>
      </div>

      {/* Scrollable WhatsApp Message Stream */}
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 wa-chat-backdrop p-3.5 overflow-y-auto sutra-scroll space-y-2.5"
      >
        {messages.map((msg) => {
          const isOutgoing = msg.direction === 'outgoing';
          const isSystem = msg.direction === 'system';

          if (isSystem) {
            return (
              <div
                key={msg.id}
                className="mx-auto max-w-[92%] rounded-lg bg-[#FFFFFF]/90 border border-[#E2DFD7] px-3 py-1.5 text-center text-[11px] text-[#5C6066]"
              >
                {msg.text}
              </div>
            );
          }

          return (
            <div
              key={msg.id}
              className={`max-w-[92%] rounded-xl px-3 py-2.5 text-xs leading-relaxed shadow-[0_1px_1px_rgba(0,0,0,0.06)] ${
                isOutgoing
                  ? 'ml-auto bg-[#D9FDD3] text-[#17191C] rounded-tr-xs'
                  : 'mr-auto bg-[#FFFFFF] text-[#17191C] rounded-tl-xs border border-[#E2DFD7]/80'
              }`}
            >
              {/* Subtle quiet text kicker when needed */}
              {msg.actionTag && msg.kind !== 'escrow-dispatch' && (
                <div className="mb-1 text-[11px] font-semibold text-[#1E3A5F]">
                  {msg.actionTag}
                </div>
              )}

              {/* Media Capture Attachment (SHG Member) */}
              {msg.kind === 'media-capture' && msg.imageUrl && (
                <div className="mb-1.5 space-y-1.5">
                  <div className="rounded-lg overflow-hidden aspect-[4/3] bg-[#EFECE6]">
                    <img
                      src={msg.imageUrl}
                      alt={`${craft.craftName} workshop capture`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <p className="text-xs text-[#17191C]">{msg.caption ?? msg.text}</p>
                </div>
              )}

              {/* Voice Note Attachment (SHG Member) */}
              {msg.kind === 'voice-note' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onToggleVoice(voiceKey)}
                      aria-label={voiceActive ? 'Pause artisan voice note' : 'Play artisan voice note'}
                      className="w-8 h-8 rounded-full bg-[#075E54] text-white flex items-center justify-center shrink-0 cursor-pointer hover:bg-[#064E46] transition-colors"
                    >
                      {voiceActive ? (
                        <Pause className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      )}
                    </button>
                    <div className="flex-1 flex items-center gap-[3px] h-6" aria-hidden="true">
                      {WAVE_HEIGHTS.map((h, i) => (
                        <span
                          key={i}
                          className={`w-1 rounded-full transition-colors ${
                            voiceActive ? 'bg-[#075E54]' : 'bg-[#075E54]/45'
                          }`}
                          style={{ height: `${Math.round(h * 0.65)}%` }}
                        />
                      ))}
                    </div>
                    <span className="text-[10px] font-mono-tabular text-[#5C6066]">
                      {craft.voiceNote.durationLabel}
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-black/10 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#5C6066]">
                      <span>Transcript · {craft.personas.member.language}</span>
                      <button
                        type="button"
                        onClick={() => setShowDialect((v) => !v)}
                        className="underline text-[#075E54] font-medium cursor-pointer"
                      >
                        {showDialect ? 'English' : 'Dialect'}
                      </button>
                    </div>
                    <p className="text-xs text-[#17191C]">
                      {showDialect ? craft.voiceNote.dialectScript : craft.voiceNote.englishTranslation}
                    </p>
                  </div>
                </div>
              )}

              {/* 3-Tier Fair Price Card (SHG Member) */}
              {msg.kind === 'price-card' && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#17191C]">
                    Fair Price Card · {craft.giCode}
                  </div>
                  <div className="space-y-1 pt-1 border-t border-[#E2DFD7] text-xs font-mono-tabular">
                    <div className="flex justify-between text-[#5C6066] line-through">
                      <span className="font-sans">Local Trader</span>
                      <span className="text-[#B91C1C]">
                        ₹{craft.pricing.localTraderOffer.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-[#5C6066]">Walk-Away Floor</span>
                      <span className="font-semibold">₹{computedFloor.toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between text-[#15803D] font-semibold">
                      <span className="font-sans">Fair Wholesale</span>
                      <span>₹{computedWholesale.toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-[#5C6066]">Boutique Retail</span>
                      <span>₹{computedRetail.toLocaleString('en-IN')}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* SHG Leader Approval Card */}
              {msg.kind === 'approval-request' && (
                <div className="space-y-2.5">
                  <p className="text-xs text-[#17191C]">{msg.text}</p>
                  <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-[#F7F6F2] border border-[#E2DFD7] font-mono-tabular text-[11px]">
                    <div>
                      <span className="block font-sans text-[10px] text-[#5C6066]">Unit Rate</span>
                      <span className="font-semibold text-[#15803D]">
                        ₹{proposal.unitPrice.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div>
                      <span className="block font-sans text-[10px] text-[#5C6066]">Lot &amp; Split</span>
                      <span className="font-semibold text-[#17191C]">
                        {proposal.quantity} pcs · {proposal.clusterSplit.length} homes
                      </span>
                    </div>
                    <div>
                      <span className="block font-sans text-[10px] text-[#5C6066]">UPI Advance</span>
                      <span className="font-semibold text-[#1E3A5F]">
                        ₹{proposal.advanceAmount.toLocaleString('en-IN')} ({proposal.advancePercent}%)
                      </span>
                    </div>
                    <div>
                      <span className="block font-sans text-[10px] text-[#5C6066]">Window</span>
                      <span className="font-semibold text-[#17191C]">{proposal.deadlineDays} days</span>
                    </div>
                  </div>

                  {leaderDecision === 'pending' && onApproveOrder && onCounterOrder && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={onApproveOrder}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve Order</span>
                      </button>
                      <button
                        type="button"
                        onClick={onCounterOrder}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#FFFFFF] hover:bg-[#F7F6F2] border border-[#E2DFD7] text-[#17191C] text-xs font-medium whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Counter +6%</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Escrow & Pickup QR Receipt */}
              {msg.kind === 'escrow-dispatch' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>{msg.actionTag}</span>
                  </div>
                  <p className="text-xs text-[#17191C]">{msg.text}</p>
                  <div className="flex items-center gap-2.5 p-2 rounded-lg bg-[#F7F6F2] border border-[#E2DFD7]">
                    <MiniQrSvg seed={`${craft.id}-${proposal.quantity}-${proposal.unitPrice}`} />
                    <div className="min-w-0 text-[11px] font-mono-tabular">
                      <div className="font-sans font-semibold text-[#17191C] truncate flex items-center gap-1">
                        <QrCode className="w-3 h-3 text-[#1E3A5F]" />
                        <span>Unified Pickup Lot</span>
                      </div>
                      <div className="text-[#5C6066]">
                        {proposal.quantity} {craft.unitLabel}s · {proposal.deadlineDays}d SLA
                      </div>
                      <div className="text-[#15803D] font-semibold">
                        Advance: ₹{proposal.advanceAmount.toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Standard Text & Dealer Quote */}
              {(!msg.kind || msg.kind === 'text' || msg.kind === 'dealer-quote') && (
                <div className="space-y-2">
                  <p>{msg.text}</p>
                  {msg.canDispatchToLeader &&
                    leaderDecision !== 'approved' &&
                    onDispatchToLeader && (
                      <button
                        type="button"
                        onClick={onDispatchToLeader}
                        className="w-full py-2 px-3 rounded-lg bg-[#1E3A5F] hover:bg-[#152B47] text-white text-xs font-semibold cursor-pointer transition-colors"
                      >
                        Send Terms to SHG Leader
                      </button>
                    )}
                </div>
              )}

              <div className="mt-1 flex items-center justify-end gap-1 text-[10px] font-mono-tabular text-[#5C6066]">
                <span>{msg.timestamp}</span>
                {isOutgoing && <CheckCheck className="w-3.5 h-3.5 text-[#0284C7]" />}
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Actions Strip */}
      <div className="px-3 py-2 bg-[#F7F6F2] border-t border-[#E2DFD7] flex flex-wrap gap-1.5 shrink-0">
        {quickActions.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={action.onClick}
            disabled={quickActionsDisabled}
            className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              action.tone === 'danger'
                ? 'bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]'
                : action.tone === 'accent'
                ? 'bg-[#1E3A5F] hover:bg-[#152B47] text-white'
                : 'bg-[#FFFFFF] hover:bg-[#EFECE6] text-[#17191C] border border-[#E2DFD7]'
            }`}
          >
            {action.label}
          </button>
        ))}
      </div>

      {/* Message Composer */}
      <form
        onSubmit={handleSubmit}
        className="px-3 py-2.5 bg-[#FFFFFF] border-t border-[#E2DFD7] flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={isSendingMessage}
          placeholder={placeholder}
          aria-label={`Message as ${roleTitle}`}
          className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#F7F6F2] border border-[#E2DFD7] text-xs text-[#17191C] placeholder-[#7B8088] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F]"
        />
        <button
          type="submit"
          aria-label={`Send message from ${roleTitle}`}
          disabled={isSendingMessage}
          className="p-2 rounded-lg bg-[#075E54] hover:bg-[#064E46] text-white shrink-0 cursor-pointer transition-colors"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
};
