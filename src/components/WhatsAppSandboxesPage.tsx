import React, { useState } from 'react';
import { AlertCircle, LoaderCircle, MessageCircle, RotateCcw, Send, Users, X } from 'lucide-react';
import { useSutra } from '../context/SutraContext';
import { CraftId, SandboxRole } from '../types/sutra';
import { WhatsAppSandboxColumn } from './WhatsAppSandboxColumn';

export const WhatsAppSandboxesPage: React.FC = () => {
  const {
    crafts,
    activeCraft,
    activeCraftId,
    setActiveCraftId,
    memberMessages,
    leaderMessages,
    dealerMessages,
    dealerInboxThreads,
    sendMemberMessage,
    sendLeaderMessage,
    sendDealerMessage,
    sendDealerInboxMessage,
    forwardDealerMessageToGroup,
    proposal,
    computedFloor,
    computedWholesale,
    computedRetail,
    leaderDecision,
    agentActionError,
    isEvaluatingOffer,
    dispatchTermsToLeader,
    approveOrderAsLeader,
    counterOrderAsLeader,
    isPlayingVoice,
    activeVoiceId,
    toggleVoiceNote,
    resetWorkspace,
  } = useSutra();

  const [mobileRole, setMobileRole] = useState<SandboxRole>('member');
  const [inboxOpen, setInboxOpen] = useState(false);
  const [selectedInboxId, setSelectedInboxId] = useState<'group' | CraftId>('group');
  const [inboxDraft, setInboxDraft] = useState('');

  const lowballPrice =
    activeCraft.id === 'pochampally-ikat'
      ? 1600
      : activeCraft.id === 'moradabad-brass'
      ? 1950
      : 480;

  const selectedDealerCraft =
    selectedInboxId === 'group'
      ? null
      : crafts.find((craft) => craft.id === selectedInboxId) ?? null;
  const selectedInboxMessages =
    selectedInboxId === 'group'
      ? [...memberMessages, ...leaderMessages]
      : selectedDealerCraft
      ? dealerInboxThreads[selectedDealerCraft.id] ?? []
      : [];

  return (
    <main className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col gap-3 flex-1 lg:flex-none lg:h-[calc(100vh-57px)] lg:max-h-[calc(100vh-57px)] lg:overflow-hidden">
      {/* Compact Workspace Header & Cluster Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-3">
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#17191C]">
            WhatsApp Sandboxes
          </h1>
          <p className="text-xs sm:text-sm text-[#5C6066]">
            Synchronized SHG Member, SHG Leader, and B2B Dealer simulation.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap max-w-full">
          <div
            role="group"
            aria-label="Select craft cluster"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#EFECE6] max-w-full overflow-x-auto"
          >
            {crafts.map((c) => {
              const active = c.id === activeCraftId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveCraftId(c.id)}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#FFFFFF] text-[#17191C] shadow-xs'
                      : 'text-[#5C6066] hover:text-[#17191C]'
                  }`}
                >
                  {c.shortName}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setInboxOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#075E54] hover:bg-[#064E46] text-xs font-medium text-white whitespace-nowrap cursor-pointer transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Leader Inbox</span>
          </button>

          <button
            type="button"
            onClick={resetWorkspace}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFFFFF] hover:bg-[#EFECE6] border border-[#E2DFD7] text-xs font-medium text-[#17191C] whitespace-nowrap cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Mobile / Tablet Role Switcher */}
      <div className="lg:hidden grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#EFECE6] shrink-0">
        {(
          [
            { id: 'member', label: '1. SHG Member' },
            { id: 'leader', label: leaderDecision === 'pending' ? '2. SHG Leader (Action)' : '2. SHG Leader' },
            { id: 'dealer', label: '3. Dealer' },
          ] as { id: SandboxRole; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobileRole(tab.id)}
            className={`py-2 px-2 rounded-md text-xs font-medium whitespace-nowrap truncate cursor-pointer transition-colors ${
              mobileRole === tab.id
                ? 'bg-[#FFFFFF] text-[#1E3A5F] shadow-xs'
                : 'text-[#5C6066]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {agentActionError && (
        <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#B91C1C]" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{agentActionError}</span>
        </div>
      )}
      {isEvaluatingOffer && (
        <div className="flex items-center gap-2 text-xs text-[#1E3A5F]" role="status">
          <LoaderCircle className="h-4 w-4 animate-spin" />
          Evaluating the dealer offer against price and member-capacity rules…
        </div>
      )}

      {/* 3 Synchronized WhatsApp Sandboxes Side by Side */}
      <div className="grid grid-cols-1 lg:grid-cols-3 lg:grid-rows-1 gap-4 flex-1 min-h-0">
        {/* Sandbox 1: SHG Member */}
        <div className={`${mobileRole === 'member' ? 'block' : 'hidden'} lg:block h-full min-h-0 overflow-hidden`}>
          <WhatsAppSandboxColumn
            role="member"
            stepNumber="01"
            roleTitle="SHG Member"
            personName={activeCraft.personas.member.name}
            personSub={`${activeCraft.personas.member.roleLabel} · ${activeCraft.personas.member.language}`}
            phoneNumber={activeCraft.personas.member.phone}
            messages={memberMessages}
            placeholder="Send craft photo note or loom update..."
            onSendText={(t) => sendMemberMessage(t, false)}
            quickActions={[
              {
                label: 'Submit New Craft Lot',
                onClick: () =>
                  sendMemberMessage(
                    `Fresh batch of 6 ${activeCraft.unitLabel}s ready with ₹100 calibration note.`,
                    true
                  ),
              },
              {
                label: 'Confirm Loom Ready',
                onClick: () =>
                  sendMemberMessage(
                    `Workshop ready for cluster dispatch — raw yarn stocked.`
                  ),
              },
            ]}
            craft={activeCraft}
            proposal={proposal}
            computedFloor={computedFloor}
            computedWholesale={computedWholesale}
            computedRetail={computedRetail}
            leaderDecision={leaderDecision}
            isPlayingVoice={isPlayingVoice}
            activeVoiceId={activeVoiceId}
            onToggleVoice={(id) => toggleVoiceNote(id)}
          />
        </div>

        {/* Sandbox 2: SHG Leader */}
        <div className={`${mobileRole === 'leader' ? 'block' : 'hidden'} lg:block h-full min-h-0 overflow-hidden`}>
          <WhatsAppSandboxColumn
            role="leader"
            stepNumber="02"
            roleTitle="SHG Leader"
            personName={activeCraft.personas.leader.name}
            personSub={`${activeCraft.personas.leader.roleLabel} · ${activeCraft.personas.leader.location}`}
            phoneNumber={activeCraft.personas.leader.phone}
            messages={leaderMessages}
            placeholder="Message cluster members or confirm dispatch..."
            onSendText={sendLeaderMessage}
            quickActions={
              leaderDecision === 'pending'
                ? [
                    {
                      label: 'Approve Pending Order',
                      onClick: approveOrderAsLeader,
                      tone: 'accent',
                    },
                    {
                      label: 'Counter +6%',
                      onClick: counterOrderAsLeader,
                    },
                  ]
                : [
                    {
                      label: 'Ping Cluster Members',
                      onClick: () =>
                        sendLeaderMessage(
                          `All ${activeCraft.swarm.peers.length + 1} households: please confirm weekly loom availability for upcoming bulk lot.`
                        ),
                    },
                    {
                      label: 'Confirm Quality Check',
                      onClick: () =>
                        sendLeaderMessage(
                          `GI quality check completed for ${activeCraft.shortName} lot. Ready for dealer booking.`
                        ),
                    },
                  ]
            }
            craft={activeCraft}
            proposal={proposal}
            computedFloor={computedFloor}
            computedWholesale={computedWholesale}
            computedRetail={computedRetail}
            leaderDecision={leaderDecision}
            onApproveOrder={approveOrderAsLeader}
            onCounterOrder={counterOrderAsLeader}
            isPlayingVoice={isPlayingVoice}
            activeVoiceId={activeVoiceId}
            onToggleVoice={(id) => toggleVoiceNote(id)}
          />
        </div>

        {/* Sandbox 3: B2B Dealer */}
        <div className={`${mobileRole === 'dealer' ? 'block' : 'hidden'} lg:block h-full min-h-0 overflow-hidden`}>
          <WhatsAppSandboxColumn
            role="dealer"
            stepNumber="03"
            roleTitle="Dealer (B2B Buyer)"
            personName={activeCraft.personas.dealer.name}
            personSub={`${activeCraft.personas.dealer.roleLabel} · ${activeCraft.personas.dealer.location}`}
            phoneNumber={activeCraft.personas.dealer.phone}
            messages={dealerMessages}
            placeholder="Type offer (e.g. ₹3,500 for 25 units)..."
            onSendText={(t) => sendDealerMessage(t)}
            quickActionsDisabled={isEvaluatingOffer}
            isSendingMessage={isEvaluatingOffer}
            quickActions={[
              {
                label: `Lowball ₹${lowballPrice.toLocaleString('en-IN')}`,
                tone: 'danger',
                onClick: () =>
                  sendDealerMessage(
                    `Offer ₹${lowballPrice.toLocaleString('en-IN')}/${activeCraft.unitLabel} for ${activeCraft.defaultOrderQty} units in 10 days, no advance.`,
                    'lowball'
                  ),
              },
              {
                label: 'Fair Bulk Quote',
                onClick: () =>
                  sendDealerMessage(
                    `Need ${activeCraft.id === 'channapatna-toys' ? 45 : 20} ${activeCraft.unitLabel}s in 14 days at fair wholesale rate.`,
                    'realistic'
                  ),
              },
              {
                label: 'Custom Dye Query',
                onClick: () =>
                  sendDealerMessage(
                    `Can we order custom natural dye shades, and how is handmade variation handled?`,
                    'custom-dye'
                  ),
              },
            ]}
            craft={activeCraft}
            proposal={proposal}
            computedFloor={computedFloor}
            computedWholesale={computedWholesale}
            computedRetail={computedRetail}
            leaderDecision={leaderDecision}
            onDispatchToLeader={dispatchTermsToLeader}
            isPlayingVoice={isPlayingVoice}
            activeVoiceId={activeVoiceId}
            onToggleVoice={(id) => toggleVoiceNote(id)}
          />
        </div>
      </div>

      {inboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Leader WhatsApp Inbox"
          className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-3"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setInboxOpen(false);
          }}
        >
          <div className="w-full max-w-5xl h-[min(720px,calc(100vh-24px))] rounded-2xl bg-white border border-[#E2DFD7] shadow-2xl overflow-hidden grid grid-cols-[220px_1fr]">
            <aside className="bg-[#075E54] text-white flex flex-col min-h-0">
              <div className="px-3.5 py-3 border-b border-white/15">
                <div className="text-xs text-white/75">WhatsApp Inbox</div>
                <div className="font-display text-base font-bold">Padma / Cluster Leader</div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                <button
                  type="button"
                  onClick={() => setSelectedInboxId('group')}
                  className={`w-full text-left px-3 py-2.5 rounded-lg flex items-center gap-2 text-xs ${
                    selectedInboxId === 'group' ? 'bg-white/20' : 'hover:bg-white/10'
                  }`}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>
                    <span className="block font-semibold">SHG Member Group</span>
                    <span className="block text-[10px] text-white/70">All cluster members</span>
                  </span>
                </button>

                {crafts.map((craft) => (
                  <button
                    key={craft.id}
                    type="button"
                    onClick={() => setSelectedInboxId(craft.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-lg text-xs ${
                      selectedInboxId === craft.id ? 'bg-white/20' : 'hover:bg-white/10'
                    }`}
                  >
                    <span className="block font-semibold">{craft.personas.dealer.name}</span>
                    <span className="block text-[10px] text-white/70">
                      {craft.shortName} dealer
                    </span>
                  </button>
                ))}
              </div>
            </aside>

            <section className="flex flex-col min-h-0 bg-[#F7F6F2]">
              <header className="h-[58px] px-4 bg-[#075E54] text-white flex items-center justify-between shrink-0">
                <div>
                  <div className="text-sm font-semibold">
                    {selectedDealerCraft
                      ? `${selectedDealerCraft.personas.dealer.name} · ${selectedDealerCraft.shortName}`
                      : 'SHG Member Group'}
                  </div>
                  <div className="text-[10px] text-white/75">
                    {selectedDealerCraft
                      ? selectedDealerCraft.personas.dealer.location
                      : `${activeCraft.personas.member.name} and cluster members`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInboxOpen(false)}
                  aria-label="Close leader WhatsApp Inbox"
                  className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </header>

              <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2 wa-chat-backdrop">
                {selectedInboxMessages.map((message) => (
                  <div
                    key={message.id}
                    className={`max-w-[78%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                      message.direction === 'outgoing'
                        ? 'ml-auto bg-[#D9FDD3] text-[#17191C]'
                        : 'mr-auto bg-white text-[#17191C] border border-[#E2DFD7]'
                    }`}
                  >
                    {message.actionTag && (
                      <div className="mb-1 text-[10px] font-semibold text-[#075E54]">
                        {message.actionTag}
                      </div>
                    )}
                    <p>{message.text}</p>
                    {selectedDealerCraft &&
                      message.direction === 'incoming' && (
                        <button
                          type="button"
                          onClick={() =>
                            forwardDealerMessageToGroup(selectedDealerCraft.id, message.text)
                          }
                          className="mt-2 w-full rounded-lg border border-[#075E54]/30 px-2 py-1.5 text-[10px] font-semibold text-[#075E54] hover:bg-[#075E54]/5 cursor-pointer"
                        >
                          Forward to SHG Group
                        </button>
                      )}
                    <div className="mt-1 text-right text-[9px] text-[#5C6066]">
                      {message.timestamp}
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const clean = inboxDraft.trim();
                  if (!clean) return;
                  if (selectedDealerCraft) {
                    sendDealerInboxMessage(selectedDealerCraft.id, clean);
                  } else {
                    sendLeaderMessage(clean);
                  }
                  setInboxDraft('');
                }}
                className="px-3 py-2.5 bg-white border-t border-[#E2DFD7] flex gap-2 shrink-0"
              >
                <input
                  value={inboxDraft}
                  onChange={(event) => setInboxDraft(event.target.value)}
                  placeholder={
                    selectedDealerCraft
                      ? `Message ${selectedDealerCraft.personas.dealer.name}…`
                      : 'Message the SHG member group…'
                  }
                  className="flex-1 min-w-0 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  aria-label="Send WhatsApp Inbox message"
                  className="rounded-lg bg-[#075E54] hover:bg-[#064E46] text-white p-2.5 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </section>
          </div>
        </div>
      )}
    </main>
  );
};
