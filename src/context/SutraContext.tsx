import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CRAFT_PROFILES } from '../data/crafts';
import {
  AgentStage,
  CraftId,
  CraftProfile,
  NegotiationState,
  OrderProposal,
  PageRoute,
  VisionMode,
  WhatsAppMessage,
} from '../types/sutra';
import { computeClusterSplit, computePricingTiers, PricingCalculationResult } from '../utils/sutraLogic';
import {
  computeFairPriceFloor,
  evaluateCapacityAndSwarm,
  GOLDEN_SAMPLE_BAG_COST,
  SellableCatalogItem,
} from '../utils/ondcBridgeLogic';
import { sutraApi } from '../services/sutraApi';
import { sakhiFlowApi } from '../services/sakhiFlowApi';
import { playArtisanSpeech, SpeechPlaybackHandle } from '../utils/audioPlayer';

const DEFAULT_ONDC_WORKERS = 15;
const DEFAULT_ONDC_CAPACITY_PER_WORKER = 12;

const createDefaultOndcMemberCapacities = () =>
  Array.from({ length: DEFAULT_ONDC_WORKERS }, (_, index) => ({
    id: `member-${index + 1}`,
    name: `Member ${index + 1}`,
    weeklyCapacity: DEFAULT_ONDC_CAPACITY_PER_WORKER,
    available: true,
  }));

export interface OndcOrderReceipt {
  orderId: string;
  itemName: string;
  quantity: number;
  unitPriceInr: number;
  totalInr: number;
  routingMode: 'SINGLE_SHG_ALLOCATION' | 'CLUSTER_SWARM';
  shgsRequired: number;
  womenEngaged: number;
  autoPaused: boolean;
  allocationStatus?: 'ALLOCATED' | 'AWAITING_PEER_CAPACITY';
}

interface SutraContextValue {
  page: PageRoute;
  setPage: (p: PageRoute) => void;

  crafts: CraftProfile[];
  activeCraftId: CraftId;
  activeCraft: CraftProfile;
  setActiveCraftId: (id: CraftId) => void;

  // Page 1: 3 Synchronized WhatsApp Sandboxes
  memberMessages: WhatsAppMessage[];
  leaderMessages: WhatsAppMessage[];
  dealerMessages: WhatsAppMessage[];
  sendMemberMessage: (text: string, isBatchSubmit?: boolean) => void;
  sendLeaderMessage: (text: string) => void;
  sendDealerMessage: (text: string, preset?: 'lowball' | 'realistic' | 'custom-dye') => void;
  dealerInboxThreads: Record<CraftId, WhatsAppMessage[]>;
  sendDealerInboxMessage: (craftId: CraftId, text: string) => void;
  forwardDealerMessageToGroup: (craftId: CraftId, text: string) => void;

  // Cross-sandbox Order Lifecycle
  negotiationState: NegotiationState;
  leaderDecision: 'none' | 'pending' | 'approved' | 'countered';
  proposal: OrderProposal;
  agentActionError: string | null;
  isEvaluatingOffer: boolean;
  modelReview: { status: 'online' | 'unavailable'; summary: string } | null;
  dispatchTermsToLeader: () => void;
  approveOrderAsLeader: () => void;
  counterOrderAsLeader: () => void;

  // Page 3: ONDC Seller Bridge (SakhiFlow)
  ondcListingGenerated: boolean;
  generateOndcListing: () => void;
  ondcListingPrice: number;
  setOndcListingPrice: (price: number) => void;
  ondcFloorProtectedNotice: boolean;
  ondcCommittedUnits: number;
  setOndcCommittedUnits: (units: number) => void;
  ondcLastOrder: OndcOrderReceipt | null;
  simulateOndcBulkOrder: (quantity: number) => void;
  resetOndcBridge: () => void;
  ondcCatalogItems: SellableCatalogItem[];
  addOndcCatalogItem: (item: Omit<SellableCatalogItem, 'id' | 'floorInr' | 'active'>) => void;
  updateOndcCatalogItem: (id: string, updates: Partial<SellableCatalogItem>) => void;
  removeOndcCatalogItem: (id: string) => void;
  ondcAvailableWomen: number;
  setOndcAvailableWomen: (count: number) => void;
  ondcMemberCapacities: { id: string; name: string; weeklyCapacity: number; available: boolean }[];
  updateOndcMemberCapacity: (id: string, updates: { weeklyCapacity?: number; available?: boolean }) => void;

  // Variance Clause Modal
  isVarianceModalOpen: boolean;
  setIsVarianceModalOpen: (open: boolean) => void;
  confirmVarianceAndDispatch: () => void;

  // Page 2: Simplified Multi-Agent Orchestration State
  activeAgentStage: AgentStage;
  setActiveAgentStage: (stage: AgentStage) => void;
  visionMode: VisionMode;
  setVisionMode: (mode: VisionMode) => void;
  compareSlider: number;
  setCompareSlider: (val: number) => void;

  rawMaterialCost: number;
  setRawMaterialCost: (val: number) => void;
  masterDays: number;
  setMasterDays: (val: number) => void;
  dailyFairWage: number;
  setDailyFairWage: (val: number) => void;
  includeHiddenLabor: boolean;
  setIncludeHiddenLabor: (val: boolean) => void;
  computedFloor: number;
  computedWholesale: number;
  computedRetail: number;
  masterLaborTotal: number;

  // Audio playback
  isPlayingVoice: boolean;
  activeVoiceId: string | null;
  toggleVoiceNote: (voiceId: string, craftOverride?: CraftProfile) => void;

  // Live backend / AI / DB state
  backendMode: 'checking' | 'live' | 'open-local';
  isNegotiating: boolean;
  ondcBecknCatalog: Record<string, unknown> | null;
  liveVisionOutput: CraftProfile['vision'] | null;
  pricingRagNorms: Record<string, unknown> | null;

  resetWorkspace: () => void;
}

const SutraContext = createContext<SutraContextValue | undefined>(undefined);

function timeNow(): string {
  return new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function buildInitialThreads(craft: CraftProfile) {
  const qty = craft.defaultOrderQty;
  const unitPrice = craft.pricing.recommendedWholesale;
  const totalValue = qty * unitPrice;
  const advPct = craft.swarm.advanceRequiredPercent;
  const advAmount = Math.round(totalValue * (advPct / 100));

  const initialProposal: OrderProposal = {
    unitPrice,
    quantity: qty,
    deadlineDays: craft.leadTimeDays,
    advancePercent: advPct,
    advanceAmount: advAmount,
    totalValue,
    clusterSplit: computeClusterSplit(craft, qty, unitPrice),
    varianceAccepted: false,
    dealerNote: 'Standard GI wholesale lot',
  };

  const memberMessages: WhatsAppMessage[] = [
    {
      id: 'm-1',
      direction: 'outgoing',
      senderLabel: craft.personas.member.name,
      timestamp: '09:12 am',
      kind: 'media-capture',
      imageUrl: craft.workshopImageUrl,
      caption: `New batch ready · ₹100 note placed beside ${craft.unitLabel} for calibration.`,
      text: `Uploaded craft photo with ₹100 note reference.`,
    },
    {
      id: 'm-2',
      direction: 'outgoing',
      senderLabel: craft.personas.member.name,
      timestamp: '09:13 am',
      kind: 'voice-note',
      text: craft.voiceNote.englishTranslation,
    },
    {
      id: 'm-3',
      direction: 'incoming',
      senderLabel: 'SUTRA Guild Bot',
      timestamp: '09:14 am',
      kind: 'price-card',
      text: `Fair Price Card ready (${craft.giCode}). Floor ₹${craft.pricing.walkAwayFloor.toLocaleString('en-IN')} · Fair Wholesale ₹${unitPrice.toLocaleString('en-IN')}.`,
    },
  ];

  const leaderMessages: WhatsAppMessage[] = [
    {
      id: 'l-1',
      direction: 'incoming',
      senderLabel: 'SUTRA Cluster Desk',
      timestamp: '09:15 am',
      kind: 'text',
      actionTag: 'Member Lot Verified',
      text: `${craft.personas.member.name} submitted a verified ${craft.shortName} lot (${craft.vision.dimensions}). Floor locked at ₹${craft.pricing.walkAwayFloor.toLocaleString('en-IN')}/${craft.unitLabel}.`,
    },
    {
      id: 'l-2',
      direction: 'incoming',
      senderLabel: 'SUTRA Cluster Desk',
      timestamp: '09:16 am',
      kind: 'text',
      text: `${craft.swarm.peers.length + 1} SHG households are marked available for pooled bulk orders. Incoming dealer proposals will appear here for your final approval.`,
    },
  ];

  const dealerMessages: WhatsAppMessage[] = [
    {
      id: 'd-1',
      direction: 'incoming',
      senderLabel: 'SUTRA Wholesale Agent',
      timestamp: '09:20 am',
      kind: 'text',
      actionTag: 'Shielded Desk Online',
      text: `Welcome ${craft.personas.dealer.name}. ${craft.craftName} (${craft.giCode}) is available direct from ${craft.personas.leader.location}. Fair wholesale benchmark is ₹${unitPrice.toLocaleString('en-IN')}/${craft.unitLabel} (MOQ ${craft.moq}, ${advPct}% material escrow). Send an offer or test a quick prompt below.`,
    },
  ];

  return { initialProposal, memberMessages, leaderMessages, dealerMessages };
}

function getInitialPage(): PageRoute {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('pwa') === '1') return 'pwa';
    if (params.get('autostart') === '1') return 'sandboxes';
  }
  return 'home';
}

export const SutraProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [page, setPage] = useState<PageRoute>(getInitialPage);
  const [craftsState, setCraftsState] = useState<CraftProfile[]>(CRAFT_PROFILES);
  const [activeCraftId, setActiveCraftIdState] = useState<CraftId>('pochampally-ikat');
  const [backendMode, setBackendMode] = useState<'checking' | 'live' | 'open-local'>('checking');
  const [isNegotiating, setIsNegotiating] = useState<boolean>(false);
  const [activeSutraOrderId, setActiveSutraOrderId] = useState<string>('ORD-2026-004');
  const [ondcBecknCatalog, setOndcBecknCatalog] = useState<Record<string, unknown> | null>(null);
  const [liveVisionOutput, setLiveVisionOutput] = useState<CraftProfile['vision'] | null>(null);
  const [livePricingOverride, setLivePricingOverride] = useState<PricingCalculationResult | null>(null);
  const [pricingRagNorms, setPricingRagNorms] = useState<Record<string, unknown> | null>(null);

  const activeCraft = useMemo(
    () => craftsState.find((c) => c.id === activeCraftId) ?? craftsState[0],
    [craftsState, activeCraftId]
  );

  // Orchestration controls
  const [activeAgentStage, setActiveAgentStage] = useState<AgentStage>('vision');
  const [visionMode, setVisionModeState] = useState<VisionMode>('opencv');
  const [compareSlider, setCompareSlider] = useState<number>(50);

  const [rawMaterialCost, setRawMaterialCost] = useState<number>(activeCraft.pricing.rawMaterial);
  const [masterDays, setMasterDays] = useState<number>(activeCraft.pricing.defaultMasterDays);
  const [dailyFairWage, setDailyFairWage] = useState<number>(activeCraft.pricing.defaultDailyWage);
  const [includeHiddenLabor, setIncludeHiddenLabor] = useState<boolean>(true);

  const pricingComputed = useMemo(() => {
    if (livePricingOverride) return livePricingOverride;
    return computePricingTiers({
      rawMaterialCost,
      masterDays,
      dailyFairWage,
      hiddenHouseholdLabor: activeCraft.pricing.hiddenHouseholdLabor,
      includeHiddenLabor,
      wholesaleMarginSpread:
        activeCraft.pricing.recommendedWholesale - activeCraft.pricing.walkAwayFloor,
      retailToWholesaleRatio:
        activeCraft.pricing.recommendedRetail / activeCraft.pricing.recommendedWholesale,
    });
  }, [
    livePricingOverride,
    rawMaterialCost,
    masterDays,
    dailyFairWage,
    includeHiddenLabor,
    activeCraft,
  ]);

  const initialBundle = useMemo(() => buildInitialThreads(activeCraft), [activeCraft]);

  const [memberMessages, setMemberMessages] = useState<WhatsAppMessage[]>(initialBundle.memberMessages);
  const [leaderMessages, setLeaderMessages] = useState<WhatsAppMessage[]>(initialBundle.leaderMessages);
  const [dealerMessages, setDealerMessages] = useState<WhatsAppMessage[]>(initialBundle.dealerMessages);
  const [dealerInboxThreads, setDealerInboxThreads] = useState<Record<CraftId, WhatsAppMessage[]>>(() =>
    CRAFT_PROFILES.reduce((threads, craft) => {
      const fresh = buildInitialThreads(craft);
      threads[craft.id] = fresh.dealerMessages;
      return threads;
    }, {} as Record<CraftId, WhatsAppMessage[]>)
  );
  const [proposal, setProposal] = useState<OrderProposal>(initialBundle.initialProposal);
  const [negotiationState, setNegotiationState] = useState<NegotiationState>('IDLE');
  const [leaderDecision, setLeaderDecision] = useState<'none' | 'pending' | 'approved' | 'countered'>('none');
  const [agentActionError, setAgentActionError] = useState<string | null>(null);
  const [isEvaluatingOffer, setIsEvaluatingOffer] = useState(false);
  const negotiationRequestId = useRef(0);
  const offerEvaluationInFlight = useRef(false);
  const activeOfferRequestId = useRef<number | null>(null);
  const [modelReview, setModelReview] = useState<{
    status: 'online' | 'unavailable';
    summary: string;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const requestIdAtStart = negotiationRequestId.current;
    void sutraApi
      .getClusterLedger(`agent-${activeCraft.id}`, controller.signal)
      .then((snapshot) => {
        if (
          controller.signal.aborted ||
          requestIdAtStart !== negotiationRequestId.current ||
          !snapshot.order
        ) return;
        if (snapshot.order.proposal) setProposal(snapshot.order.proposal);
        if (snapshot.order.negotiation_state) {
          setNegotiationState(snapshot.order.negotiation_state);
        }
        setLeaderDecision(snapshot.order.leader_decision);
        if (snapshot.order.model_status && snapshot.order.model_summary) {
          setModelReview({
            status: snapshot.order.model_status,
            summary: snapshot.order.model_summary,
          });
        }
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setAgentActionError(
          error instanceof Error ? error.message : 'Unable to load the persisted agent order.'
        );
      });
    return () => controller.abort();
  }, [activeCraft.id]);
  const [isVarianceModalOpen, setIsVarianceModalOpen] = useState<boolean>(false);

  // Page 3: ONDC Seller Bridge state
  const bagFairPriceFloor = useMemo(() => computeFairPriceFloor(GOLDEN_SAMPLE_BAG_COST).trueFloorInr, []);
  const [ondcListingGenerated, setOndcListingGenerated] = useState<boolean>(false);
  const [ondcListingPrice, setOndcListingPriceState] = useState<number>(bagFairPriceFloor);
  const [ondcFloorProtectedNotice, setOndcFloorProtectedNotice] = useState<boolean>(false);
  const [ondcCommittedUnits, setOndcCommittedUnits] = useState<number>(108);
  const [ondcLastOrder, setOndcLastOrder] = useState<OndcOrderReceipt | null>(null);
  const [ondcAvailableWomen, setOndcAvailableWomenState] = useState<number>(DEFAULT_ONDC_WORKERS);
  const [ondcMemberCapacities, setOndcMemberCapacities] = useState<
    { id: string; name: string; weeklyCapacity: number; available: boolean }[]
  >(createDefaultOndcMemberCapacities);
  const [ondcCatalogItems, setOndcCatalogItems] = useState<SellableCatalogItem[]>([
    {
      id: 'SHG-BAG-001',
      name: 'Handwoven SHG Cotton-Jute Tote Bag',
      shortDesc: 'Handwoven natural cotton-jute tote with indigo border.',
      dimensionsCm: '36 × 28 × 12 cm',
      priceInr: bagFairPriceFloor,
      floorInr: bagFairPriceFloor,
      availableQty: 72,
      active: true,
    },
  ]);

  // Voice playback
  const [isPlayingVoice, setIsPlayingVoice] = useState<boolean>(false);
  const [activeVoiceId, setActiveVoiceId] = useState<string | null>(null);
  const audioRef = useRef<SpeechPlaybackHandle | null>(null);

  const stopVoice = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.stop();
      audioRef.current = null;
    }
    setIsPlayingVoice(false);
    setActiveVoiceId(null);
  }, []);

  const toggleVoiceNote = useCallback(
    (voiceId: string, craftOverride?: CraftProfile) => {
      if (isPlayingVoice && activeVoiceId === voiceId) {
        stopVoice();
        return;
      }
      stopVoice();
      const target = craftOverride ?? activeCraft;
      setIsPlayingVoice(true);
      setActiveVoiceId(voiceId);
      audioRef.current = playArtisanSpeech(
        target.voiceNote.englishTranslation,
        target.voiceNote.speechLang,
        () => {
          setIsPlayingVoice(false);
          setActiveVoiceId(null);
        }
      );
    },
    [isPlayingVoice, activeVoiceId, stopVoice, activeCraft]
  );

  const setVisionMode = useCallback((mode: VisionMode) => {
    setVisionModeState(mode);
  }, []);

  // Debounced live Pricing Oracle sync when pricing parameters change
  useEffect(() => {
    setLivePricingOverride(null);
    if (backendMode === 'open-local') return;
    let cancelled = false;
    const timer = globalThis.setTimeout(() => {
      void sutraApi
        .runPricingOracle({
          craftId: activeCraft.id,
          rawMaterialCost,
          masterDays,
          dailyFairWage,
          hiddenHouseholdLabor: activeCraft.pricing.hiddenHouseholdLabor,
          includeHiddenLabor,
          wholesaleMarginSpread:
            activeCraft.pricing.recommendedWholesale - activeCraft.pricing.walkAwayFloor,
          retailToWholesaleRatio:
            activeCraft.pricing.recommendedRetail / activeCraft.pricing.recommendedWholesale,
        })
        .then((res) => {
          if (cancelled || res.mode !== 'live') return;
          setLivePricingOverride({
            floor: res.floor,
            wholesale: res.wholesale,
            retail: res.retail,
            masterLaborTotal: res.masterLaborTotal,
          });
          if (res.ragNorms) setPricingRagNorms(res.ragNorms);
        });
    }, 220);
    return () => {
      cancelled = true;
      globalThis.clearTimeout(timer);
    };
  }, [
    backendMode,
    activeCraft.id,
    activeCraft.pricing.hiddenHouseholdLabor,
    activeCraft.pricing.recommendedWholesale,
    activeCraft.pricing.walkAwayFloor,
    activeCraft.pricing.recommendedRetail,
    rawMaterialCost,
    masterDays,
    dailyFairWage,
    includeHiddenLabor,
  ]);

  const resetForCraft = useCallback(
    (craft: CraftProfile) => {
      stopVoice();
      const fresh = buildInitialThreads(craft);
      setRawMaterialCost(craft.pricing.rawMaterial);
      setMasterDays(craft.pricing.defaultMasterDays);
      setDailyFairWage(craft.pricing.defaultDailyWage);
      setIncludeHiddenLabor(true);
      setVisionModeState('opencv');
      setCompareSlider(50);
      setMemberMessages(fresh.memberMessages);
      setLeaderMessages(fresh.leaderMessages);
      setDealerMessages(fresh.dealerMessages);
      setDealerInboxThreads((threads) => ({ ...threads, [craft.id]: fresh.dealerMessages }));
      setProposal(fresh.initialProposal);
      setNegotiationState('IDLE');
      setLeaderDecision('none');
      setAgentActionError(null);
      negotiationRequestId.current += 1;
      setIsEvaluatingOffer(offerEvaluationInFlight.current);
      setModelReview(null);
      setIsVarianceModalOpen(false);
    },
    [stopVoice]
  );

  const setActiveCraftId = useCallback(
    (id: CraftId) => {
      const next = craftsState.find((c) => c.id === id) ?? craftsState[0];
      setActiveCraftIdState(id);
      resetForCraft(next);
    },
    [craftsState, resetForCraft]
  );

  const resetWorkspace = useCallback(() => {
    resetForCraft(activeCraft);
  }, [activeCraft, resetForCraft]);

  // 1. SHG Member Sandbox Action
  const sendMemberMessage = useCallback(
    (text: string, isBatchSubmit = false) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const ts = timeNow();

      const outgoing: WhatsAppMessage = {
        id: `m-${Date.now()}`,
        direction: 'outgoing',
        senderLabel: activeCraft.personas.member.name,
        timestamp: ts,
        kind: isBatchSubmit ? 'media-capture' : 'text',
        imageUrl: isBatchSubmit ? activeCraft.workshopImageUrl : undefined,
        caption: isBatchSubmit ? trimmed : undefined,
        text: trimmed,
      };

      setMemberMessages((prev) => [...prev, outgoing]);

      void sutraApi
        .notifyMemberInbound({
          craftId: activeCraft.id,
          senderPhone: activeCraft.personas.member.phone,
          text: trimmed,
          messageType: isBatchSubmit ? 'batch_submit' : 'text',
          orderId: activeSutraOrderId,
        })
        .then((res) => {
          if (res.mode === 'live') setBackendMode('live');
          const botAck: WhatsAppMessage = {
            id: `m-ack-${Date.now() + 1}`,
            direction: 'incoming',
            senderLabel: 'SUTRA Guild Bot',
            timestamp: timeNow(),
            kind: 'text',
            actionTag: isBatchSubmit ? 'Logged to SHG' : 'Synced',
            text:
              res.ackText ??
              (isBatchSubmit
                ? `Batch logged and shared with SHG Leader ${activeCraft.personas.leader.name}. Floor protected at ₹${pricingComputed.floor.toLocaleString('en-IN')}.`
                : `Update received and synced with SHG Leader ${activeCraft.personas.leader.name}.`),
          };
          setMemberMessages((prev) => [...prev, botAck]);
        });

      setLeaderMessages((prev) => [
        ...prev,
        {
          id: `l-sync-${Date.now() + 2}`,
          direction: 'incoming',
          senderLabel: activeCraft.personas.member.name,
          timestamp: ts,
          kind: 'text',
          actionTag: isBatchSubmit ? 'New Member Lot' : 'Member Update',
          text: `${activeCraft.personas.member.name}: "${trimmed}"`,
        },
      ]);

      if (isBatchSubmit) {
        setDealerMessages((prev) => [
          ...prev,
          {
            id: `d-stock-${Date.now() + 3}`,
            direction: 'system',
            senderLabel: 'SUTRA',
            timestamp: ts,
            text: `Live SHG Stock Update: ${activeCraft.personas.leader.location} logged a fresh verified ${activeCraft.shortName} lot (Wholesale ₹${pricingComputed.wholesale.toLocaleString('en-IN')}/${activeCraft.unitLabel}).`,
          },
        ]);
      }
    },
    [activeCraft, activeSutraOrderId, pricingComputed.floor, pricingComputed.wholesale]
  );

  // 2. SHG Leader Sandbox Action
  const sendLeaderMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const ts = timeNow();

      setLeaderMessages((prev) => [
        ...prev,
        {
          id: `l-${Date.now()}`,
          direction: 'outgoing',
          senderLabel: activeCraft.personas.leader.name,
          timestamp: ts,
          kind: 'text',
          text: trimmed,
        },
      ]);

      setMemberMessages((prev) => [
        ...prev,
        {
          id: `m-from-l-${Date.now() + 1}`,
          direction: 'incoming',
          senderLabel: `SHG Leader · ${activeCraft.personas.leader.name}`,
          timestamp: ts,
          kind: 'text',
          text: trimmed,
        },
      ]);

      if (/quality|dealer|booking|dispatch|ready|stock/i.test(trimmed)) {
        setDealerMessages((prev) => [
          ...prev,
          {
            id: `d-from-l-${Date.now() + 2}`,
            direction: 'system',
            senderLabel: 'SUTRA',
            timestamp: ts,
            text: `SHG Leader ${activeCraft.personas.leader.name}: "${trimmed}"`,
          },
        ]);
      }
    },
    [activeCraft]
  );

  // 3. Dealer Sandbox Action
  const sendDealerMessage = useCallback(
    (text: string, preset?: 'lowball' | 'realistic' | 'custom-dye') => {
      const trimmed = text.trim();
      if (!trimmed || offerEvaluationInFlight.current) return;
      const ts = timeNow();
      const orderId = `agent-${activeCraft.id}`;
      offerEvaluationInFlight.current = true;
      const currentRequestId = ++negotiationRequestId.current;
      activeOfferRequestId.current = currentRequestId;
      setAgentActionError(null);
      setIsVarianceModalOpen(false);
      setNegotiationState('IDLE');
      setIsEvaluatingOffer(true);
      setDealerMessages((messages) =>
        messages.map((message) => ({ ...message, canDispatchToLeader: false }))
      );
      setDealerInboxThreads((threads) => ({
        ...threads,
        [activeCraftId]: (threads[activeCraftId] ?? []).map((message) => ({
          ...message,
          canDispatchToLeader: false,
        })),
      }));

      const dealerMsg: WhatsAppMessage = {
        id: `d-${Date.now()}`,
        direction: 'outgoing',
        senderLabel: activeCraft.personas.dealer.name,
        timestamp: ts,
        kind: 'text',
        text: trimmed,
      };

      setDealerMessages((prev) => [...prev, dealerMsg]);
      setDealerInboxThreads((threads) => ({
        ...threads,
        [activeCraftId]: [...(threads[activeCraftId] ?? []), dealerMsg],
      }));

      void sutraApi
        .evaluateDealerNegotiation({
          craft: activeCraft,
          text: trimmed,
          floor: pricingComputed.floor,
          wholesale: pricingComputed.wholesale,
          currentProposal: proposal,
          orderId,
          pricingInputs: {
            rawMaterialCost,
            masterDays,
            dailyFairWage,
            hiddenHouseholdLabor: activeCraft.pricing.hiddenHouseholdLabor,
            includeHiddenLabor,
            wholesaleMarginSpread:
              activeCraft.pricing.recommendedWholesale - activeCraft.pricing.walkAwayFloor,
            retailToWholesaleRatio:
              activeCraft.pricing.recommendedRetail / activeCraft.pricing.recommendedWholesale,
          },
          preset,
        })
        .then((evaluated) => {
          if (currentRequestId !== negotiationRequestId.current) return;
          setBackendMode('live');
          setProposal(evaluated.proposal);
          setNegotiationState(evaluated.nextState);
          setLeaderDecision('none');
          setModelReview({
            status: evaluated.model_status,
            summary: evaluated.model_summary,
          });

          setDealerMessages((prev) => [
            ...prev,
            {
              id: `d-bot-${Date.now() + 1}`,
              direction: 'incoming',
              senderLabel: 'SUTRA Wholesale Agent',
              timestamp: timeNow(),
              kind: 'dealer-quote',
              actionTag: evaluated.actionTag,
              text: evaluated.replyText,
              canDispatchToLeader: evaluated.nextState === 'SWARM_QUOTED',
            },
          ]);
          setDealerInboxThreads((threads) => ({
            ...threads,
            [activeCraftId]: [
              ...(threads[activeCraftId] ?? []),
              {
                id: `d-inbox-${Date.now() + 1}`,
                direction: 'incoming',
                senderLabel: 'SUTRA Wholesale Agent',
                timestamp: timeNow(),
                kind: 'dealer-quote',
                actionTag: evaluated.actionTag,
                text: evaluated.replyText,
                canDispatchToLeader: evaluated.nextState === 'SWARM_QUOTED',
              },
            ],
          }));

          // Sync live shielded status into SHG Leader sandbox immediately
          const leaderAlertText =
            evaluated.nextState === 'LOWBALL_BLOCKED'
              ? `Shielded below-floor offer from ${activeCraft.personas.dealer.name}. No quote was dispatched; the cost floor remains protected.`
              : evaluated.nextState === 'SWARM_QUOTED'
              ? `Live quote drafted for ${activeCraft.personas.dealer.name}: ${evaluated.proposal.quantity} ${activeCraft.unitLabel}s @ ₹${evaluated.proposal.unitPrice.toLocaleString('en-IN')} (${evaluated.proposal.clusterSplit.length} SHG homes). Waiting for dealer to dispatch terms.`
              : `${activeCraft.personas.dealer.name} asked about custom dye/handmade variance. Agent shared GI tolerance policy.`;

          setLeaderMessages((prev) => [
            ...prev,
            {
              id: `l-live-${Date.now() + 2}`,
              direction: 'system',
              senderLabel: 'SUTRA',
              timestamp: timeNow(),
              text: leaderAlertText,
            },
          ]);
        })
        .catch((error: unknown) => {
          if (currentRequestId !== negotiationRequestId.current) return;
          setAgentActionError(
            error instanceof Error ? error.message : 'Unable to evaluate this dealer offer.'
          );
        })
        .finally(() => {
          if (activeOfferRequestId.current === currentRequestId) {
            activeOfferRequestId.current = null;
            offerEvaluationInFlight.current = false;
            setIsEvaluatingOffer(false);
          }
        });
    },
    [
      activeCraft,
      activeCraftId,
      dailyFairWage,
      includeHiddenLabor,
      masterDays,
      pricingComputed.floor,
      pricingComputed.wholesale,
      proposal,
      rawMaterialCost,
    ]
  );

  const sendDealerInboxMessage = useCallback(
    (craftId: CraftId, text: string) => {
      const craft = CRAFT_PROFILES.find((item) => item.id === craftId) ?? CRAFT_PROFILES[0];
      const trimmed = text.trim();
      if (!trimmed) return;
      const ts = timeNow();
      const outgoing: WhatsAppMessage = {
        id: `d-inbox-out-${Date.now()}`,
        direction: 'outgoing',
        senderLabel: craft.personas.leader.name,
        timestamp: ts,
        kind: 'text',
        text: trimmed,
      };
      setDealerInboxThreads((threads) => ({
        ...threads,
        [craftId]: [...(threads[craftId] ?? []), outgoing],
      }));
      void sutraApi.dispatchWhatsappWebhook({
        senderRole: 'leader',
        eventType: 'DEALER_REPLY',
        memberId: craft.personas.dealer.name,
        text: trimmed,
      });
      const initial = buildInitialThreads(craft).initialProposal;
      const pricingInputs = {
        rawMaterialCost: craft.pricing.rawMaterial,
        masterDays: craft.pricing.defaultMasterDays,
        dailyFairWage: craft.pricing.defaultDailyWage,
        hiddenHouseholdLabor: craft.pricing.hiddenHouseholdLabor,
        includeHiddenLabor: true,
        wholesaleMarginSpread:
          craft.pricing.recommendedWholesale - craft.pricing.walkAwayFloor,
        retailToWholesaleRatio:
          craft.pricing.recommendedRetail / craft.pricing.recommendedWholesale,
      };
      void sutraApi
        .evaluateDealerNegotiation({
          craft,
          text: trimmed,
          floor: craft.pricing.walkAwayFloor,
          wholesale: craft.pricing.recommendedWholesale,
          currentProposal: initial,
          orderId: `agent-${craft.id}`,
          pricingInputs,
        })
        .then((evaluated) => {
          setBackendMode('live');
          setProposal(evaluated.proposal);
          setNegotiationState(evaluated.nextState);
          setLeaderDecision('none');
          setModelReview({
            status: evaluated.model_status,
            summary: evaluated.model_summary,
          });
          const reply: WhatsAppMessage = {
            id: `d-inbox-reply-${Date.now() + 1}`,
            direction: 'incoming',
            senderLabel: craft.personas.dealer.name,
            timestamp: timeNow(),
            kind: 'dealer-quote',
            actionTag: evaluated.actionTag,
            text: evaluated.replyText,
            canDispatchToLeader: evaluated.nextState === 'SWARM_QUOTED',
          };
          setDealerInboxThreads((threads) => ({
            ...threads,
            [craftId]: [...(threads[craftId] ?? []), reply],
          }));
        })
        .catch((error: unknown) => {
          setAgentActionError(
            error instanceof Error ? error.message : 'Unable to evaluate this dealer message.'
          );
        });
    },
    []
  );

  const forwardDealerMessageToGroup = useCallback(
    (craftId: CraftId, text: string) => {
      const craft = CRAFT_PROFILES.find((item) => item.id === craftId) ?? CRAFT_PROFILES[0];
      const trimmed = text.trim();
      if (!trimmed) return;
      const ts = timeNow();
      setLeaderMessages((prev) => [
        ...prev,
        {
          id: `l-forward-${Date.now()}`,
          direction: 'outgoing',
          senderLabel: craft.personas.leader.name,
          timestamp: ts,
          kind: 'text',
          actionTag: `Forwarded from ${craft.personas.dealer.name}`,
          text: trimmed,
        },
      ]);
      setMemberMessages((prev) => [
        ...prev,
        {
          id: `m-forward-${Date.now() + 1}`,
          direction: 'incoming',
          senderLabel: craft.personas.leader.name,
          timestamp: ts,
          kind: 'text',
          actionTag: `Dealer message: ${craft.shortName}`,
          text: trimmed,
        },
      ]);
      void sutraApi.dispatchWhatsappWebhook({
        senderRole: 'leader',
        eventType: 'FORWARD_DEALER_TO_GROUP',
        memberId: craft.personas.member.name,
        text: trimmed,
      });
    },
    []
  );

  const pushApprovalCardToLeader = useCallback(
    (targetProposal: OrderProposal, craft: CraftProfile) => {
      const ts = timeNow();
      setNegotiationState('AWAITING_LEADER_APPROVAL');
      setLeaderDecision('pending');

      setDealerMessages((prev) => [
        ...prev,
        {
          id: `d-sys-${Date.now()}`,
          direction: 'system',
          senderLabel: 'SUTRA',
          timestamp: ts,
          text: `Proposal dispatched to SHG Leader ${craft.personas.leader.name} (${targetProposal.quantity} pcs @ ₹${targetProposal.unitPrice.toLocaleString('en-IN')}, ${targetProposal.advancePercent}% UPI Escrow).`,
        },
      ]);

      setLeaderMessages((prev) => [
        ...prev,
        {
          id: `l-app-${Date.now() + 1}`,
          direction: 'incoming',
          senderLabel: 'SUTRA Order Desk',
          timestamp: ts,
          kind: 'approval-request',
          actionTag: 'Approval Required',
          text: `Dealer ${craft.personas.dealer.name} proposed ${targetProposal.quantity} ${craft.unitLabel}s @ ₹${targetProposal.unitPrice.toLocaleString('en-IN')}/unit.`,
        },
      ]);

      setMemberMessages((prev) => [
        ...prev,
        {
          id: `m-pending-${Date.now() + 2}`,
          direction: 'system',
          senderLabel: 'SUTRA',
          timestamp: ts,
          text: `SHG Leader ${craft.personas.leader.name} is reviewing a verified ${targetProposal.quantity}-unit wholesale proposal @ ₹${targetProposal.unitPrice.toLocaleString('en-IN')}/${craft.unitLabel}.`,
        },
      ]);
    },
    []
  );

  const dispatchTermsToLeader = useCallback(() => {
    if (negotiationState !== 'SWARM_QUOTED') {
      setAgentActionError('Only a valid dealer quote can be sent to the SHG Leader.');
      return;
    }
    if (!proposal.varianceAccepted) {
      setIsVarianceModalOpen(true);
      return;
    }
    const dispatchRequestId = negotiationRequestId.current;
    setAgentActionError(null);
    void sutraApi
      .submitLeaderDecision({
        orderId: `agent-${activeCraft.id}`,
        craftId: activeCraft.id,
        decision: 'REQUEST_APPROVAL',
        unitPrice: proposal.unitPrice,
        quantity: proposal.quantity,
        varianceAccepted: proposal.varianceAccepted,
      })
      .then(() => {
        if (dispatchRequestId === negotiationRequestId.current) {
          pushApprovalCardToLeader(proposal, activeCraft);
        }
      })
      .catch((error: unknown) => {
        if (dispatchRequestId !== negotiationRequestId.current) return;
        setAgentActionError(
          error instanceof Error ? error.message : 'Unable to send this quote for approval.'
        );
      });
  }, [negotiationState, proposal, activeCraft, pushApprovalCardToLeader]);

  const confirmVarianceAndDispatch = useCallback(() => {
    if (negotiationState !== 'SWARM_QUOTED') {
      setAgentActionError('Only a valid dealer quote can be sent to the SHG Leader.');
      setIsVarianceModalOpen(false);
      return;
    }
    const signedProposal: OrderProposal = { ...proposal, varianceAccepted: true };
    const dispatchRequestId = negotiationRequestId.current;
    setAgentActionError(null);
    void sutraApi
      .submitLeaderDecision({
        orderId: `agent-${activeCraft.id}`,
        craftId: activeCraft.id,
        decision: 'REQUEST_APPROVAL',
        unitPrice: signedProposal.unitPrice,
        quantity: signedProposal.quantity,
        varianceAccepted: true,
      })
      .then(() => {
        if (dispatchRequestId !== negotiationRequestId.current) return;
        setProposal(signedProposal);
        setIsVarianceModalOpen(false);
        pushApprovalCardToLeader(signedProposal, activeCraft);
      })
      .catch((error: unknown) => {
        if (dispatchRequestId !== negotiationRequestId.current) return;
        setAgentActionError(
          error instanceof Error ? error.message : 'Unable to send this quote for approval.'
        );
      });
  }, [negotiationState, proposal, activeCraft, pushApprovalCardToLeader]);

  const approveOrderAsLeader = useCallback(() => {
    setAgentActionError(null);
    void sutraApi
      .submitLeaderDecision({
        orderId: `agent-${activeCraft.id}`,
        craftId: activeCraft.id,
        decision: 'APPROVE',
        unitPrice: proposal.unitPrice,
        quantity: proposal.quantity,
      })
      .then(() => {
        const ts = timeNow();
        setLeaderDecision('approved');
        setNegotiationState('CONTRACT_LOCKED');
        const primaryAlloc = proposal.clusterSplit[0];

        setLeaderMessages((prev) => [
          ...prev,
          {
            id: `l-ok-${Date.now()}`,
            direction: 'outgoing',
            senderLabel: activeCraft.personas.leader.name,
            timestamp: ts,
            kind: 'escrow-dispatch',
            actionTag: 'Order Approved & Escrow Released',
            text: `Approved ${proposal.quantity} ${activeCraft.unitLabel}s. UPI Escrow advance ₹${proposal.advanceAmount.toLocaleString('en-IN')} unlocked across ${proposal.clusterSplit.length} SHG households.`,
          },
        ]);

        setMemberMessages((prev) => [
          ...prev,
          {
            id: `m-alloc-${Date.now() + 1}`,
            direction: 'incoming',
            senderLabel: `SHG Leader · ${activeCraft.personas.leader.name}`,
            timestamp: ts,
            kind: 'escrow-dispatch',
            actionTag: 'Production Assigned',
            text: `Order confirmed! Your household allocation: ${primaryAlloc?.units ?? proposal.quantity} ${activeCraft.unitLabel}s (${primaryAlloc?.makerQrId ?? 'SUTRA-01'}). Raw-material UPI advance credited.`,
          },
        ]);

        setDealerMessages((prev) => [
          ...prev,
          {
            id: `d-locked-${Date.now() + 2}`,
            direction: 'incoming',
            senderLabel: 'SUTRA Wholesale Agent',
            timestamp: ts,
            kind: 'escrow-dispatch',
            actionTag: 'Contract Locked',
            text: `SHG Leader ${activeCraft.personas.leader.name} approved your order! ${proposal.quantity} ${activeCraft.unitLabel}s scheduled for ${proposal.deadlineDays}-day dispatch via unified IndiaPost/ONDC pickup.`,
          },
        ]);
      })
      .catch((error: unknown) => {
        setAgentActionError(
          error instanceof Error ? error.message : 'Unable to approve this order.'
        );
      });
  }, [activeCraft, proposal]);

  const counterOrderAsLeader = useCallback(() => {
    const bumpedRate = Math.round(proposal.unitPrice * 1.06);
    const newTotal = bumpedRate * proposal.quantity;
    const newAdvance = Math.round(newTotal * (proposal.advancePercent / 100));
    const updatedSplit = computeClusterSplit(activeCraft, proposal.quantity, bumpedRate);
    const updatedProposal: OrderProposal = {
      ...proposal,
      unitPrice: bumpedRate,
      totalValue: newTotal,
      advanceAmount: newAdvance,
      clusterSplit: updatedSplit,
    };

    setAgentActionError(null);
    void sutraApi
      .submitLeaderDecision({
        orderId: `agent-${activeCraft.id}`,
        craftId: activeCraft.id,
        decision: 'COUNTER',
        unitPrice: bumpedRate,
        quantity: proposal.quantity,
      })
      .then(() => {
        const ts = timeNow();
        setProposal(updatedProposal);
        setLeaderDecision('countered');
        setNegotiationState('COUNTERED');

        setLeaderMessages((prev) => [
          ...prev,
          {
            id: `l-cnt-${Date.now()}`,
            direction: 'outgoing',
            senderLabel: activeCraft.personas.leader.name,
            timestamp: ts,
            kind: 'text',
            actionTag: 'Counter Sent',
            text: `Requested updated wholesale rate of ₹${bumpedRate.toLocaleString('en-IN')}/${activeCraft.unitLabel} due to current yarn/material costs.`,
          },
        ]);

        setDealerMessages((prev) => [
          ...prev,
          {
            id: `d-cnt-${Date.now() + 1}`,
            direction: 'incoming',
            senderLabel: 'SUTRA Wholesale Agent',
            timestamp: ts,
            kind: 'dealer-quote',
            actionTag: 'SHG Leader Counter-Offer',
            canDispatchToLeader: false,
            text: `SHG Leader ${activeCraft.personas.leader.name} proposed ₹${bumpedRate.toLocaleString('en-IN')}/${activeCraft.unitLabel} (Total ₹${newTotal.toLocaleString('en-IN')}, Advance ₹${newAdvance.toLocaleString('en-IN')}). The dealer must confirm the counter before a new approval request.`,
          },
        ]);

        setMemberMessages((prev) => [
          ...prev,
          {
            id: `m-cnt-${Date.now() + 2}`,
            direction: 'system',
            senderLabel: 'SUTRA',
            timestamp: ts,
            text: `SHG Leader ${activeCraft.personas.leader.name} countered dealer offer to ₹${bumpedRate.toLocaleString('en-IN')}/${activeCraft.unitLabel} to protect material margins.`,
          },
        ]);
      })
      .catch((error: unknown) => {
        setAgentActionError(
          error instanceof Error ? error.message : 'Unable to send the leader counter-offer.'
        );
      });
  }, [activeCraft, proposal]);

  const generateOndcListing = useCallback(() => {
    setOndcListingGenerated(true);
    setOndcFloorProtectedNotice(false);
    void sutraApi.generateOndcCatalog({
      itemId: 'SHG-BAG-001',
      fairPriceFloorInr: bagFairPriceFloor,
      availableQty: Math.max(
        0,
        ondcCatalogItems.reduce((sum, item) => sum + (item.active ? item.availableQty : 0), 0)
      ),
      availableWomen: ondcAvailableWomen,
      memberCapacities: ondcMemberCapacities,
      catalogItems: ondcCatalogItems,
    });
  }, [bagFairPriceFloor, ondcAvailableWomen, ondcMemberCapacities, ondcCatalogItems]);

  const setOndcListingPrice = useCallback(
    (price: number) => {
      if (price < bagFairPriceFloor) {
        setOndcListingPriceState(bagFairPriceFloor);
        setOndcFloorProtectedNotice(true);
      } else {
        setOndcListingPriceState(Math.round(price));
        setOndcFloorProtectedNotice(false);
      }
    },
    [bagFairPriceFloor]
  );

  const simulateOndcBulkOrder = useCallback(
    async (quantity: number) => {
      negotiationRequestId.current += 1;
      setIsVarianceModalOpen(false);
      setDealerMessages((messages) =>
        messages.map((message) => ({ ...message, canDispatchToLeader: false }))
      );
      setDealerInboxThreads((threads) => ({
        ...threads,
        [activeCraftId]: (threads[activeCraftId] ?? []).map((message) => ({
          ...message,
          canDispatchToLeader: false,
        })),
      }));
      const unitPrice = Math.max(ondcListingPrice, bagFairPriceFloor);
      const cap = evaluateCapacityAndSwarm({
        shgWomenCount: ondcAvailableWomen,
        weeklyCapacityPerWoman: 12,
        committedUnits: quantity === 40 ? 0 : ondcCommittedUnits,
        incomingOrderQty: quantity,
        memberCapacities: ondcMemberCapacities,
      });

      setOndcListingGenerated(true);
      setAgentActionError(null);
      try {
        const response = await sutraApi.createOndcOrderIntake({
          itemId: 'SHG-BAG-001',
          quantity,
          lockedUnitPrice: unitPrice,
          triggerClusterSwarm: cap.routingMode === 'CLUSTER_SWARM',
          committedUnits: quantity === 40 ? 0 : ondcCommittedUnits,
          availableWomen: ondcAvailableWomen,
          memberCapacities: ondcMemberCapacities,
          catalogItems: ondcCatalogItems,
        });
        const receiptQuantity = response.quantity;
        const receiptUnitPrice = response.lockedUnitPrice;
        const totalInr = response.totalInr;
        const routingMode: OndcOrderReceipt['routingMode'] =
          response.routingMode === 'CLUSTER_SWARM'
            ? 'CLUSTER_SWARM'
            : 'SINGLE_SHG_ALLOCATION';
        const receipt: OndcOrderReceipt = {
          orderId: response.orderId,
          itemName: 'Handwoven SHG Cotton-Jute Tote Bag',
          quantity: receiptQuantity,
          unitPriceInr: receiptUnitPrice,
          totalInr,
          routingMode,
          shgsRequired: cap.shgsRequired,
          womenEngaged: cap.womenEngaged,
          autoPaused: response.autoPaused,
          allocationStatus: response.allocationStatus,
        };
        const ts = timeNow();
        const advancePercent = activeCraft.swarm.advanceRequiredPercent;
        const updatedProposal: OrderProposal = {
          ...proposal,
          unitPrice: receiptUnitPrice,
          quantity: receiptQuantity,
          totalValue: totalInr,
          advancePercent,
          advanceAmount: Math.round((totalInr * advancePercent) / 100),
          clusterSplit: computeClusterSplit(activeCraft, receiptQuantity, receiptUnitPrice),
          varianceAccepted: false,
          dealerNote: `ONDC order ${receipt.orderId}`,
        };

        setBackendMode('live');
        setOndcCommittedUnits(cap.totalUnitsRequired);
        setOndcLastOrder(receipt);
        setActiveSutraOrderId(receipt.orderId);
        setProposal(updatedProposal);
        const awaitingPeerCapacity =
          response.allocationStatus === 'AWAITING_PEER_CAPACITY';
        setNegotiationState(
          awaitingPeerCapacity ? 'AWAITING_CLUSTER_CAPACITY' : 'AWAITING_LEADER_APPROVAL'
        );
        setLeaderDecision(awaitingPeerCapacity ? 'none' : 'pending');
        setDealerMessages((prev) => [
          ...prev,
          {
            id: `d-ondc-${Date.now()}`,
            direction: 'outgoing',
            senderLabel: 'ONDC Buyer App (eSaras B2B)',
            timestamp: ts,
            kind: 'text',
            actionTag: `ONDC Order ${receipt.orderId}`,
            text: `Placed ONDC order for ${receipt.quantity} Handwoven SHG Tote Bags @ ₹${receipt.unitPriceInr}/bag (Total ₹${receipt.totalInr.toLocaleString('en-IN')}).`,
          },
          {
            id: `d-ondc-ack-${Date.now() + 1}`,
            direction: 'incoming',
            senderLabel: 'SakhiFlow ONDC Bridge',
            timestamp: ts,
            kind: 'text',
            actionTag:
              receipt.routingMode === 'CLUSTER_SWARM'
                ? `Cluster Swarm (${receipt.shgsRequired} SHGs)`
                : 'Single SHG Allocated',
            text: `FairPrice floor ₹${bagFairPriceFloor} verified. Routed to ${receipt.shgsRequired} SHG(s) (${receipt.womenEngaged} women). ${
              receipt.autoPaused ? 'ONDC stock auto-paused at 100% workload.' : ''
            } ${
              awaitingPeerCapacity
                ? 'Waiting for partner SHG capacity confirmations before leader approval.'
                : 'Awaiting SHG Leader approval.'
            }`,
          },
        ]);

        setLeaderMessages((prev) => [
          ...prev,
          {
            id: `l-ondc-${Date.now() + 2}`,
            direction: 'incoming',
            senderLabel: 'SakhiFlow ONDC Bridge',
            timestamp: ts,
            kind: awaitingPeerCapacity ? 'text' : 'approval-request',
            actionTag: `ONDC Bulk Order · ${receipt.orderId}`,
            text: `Incoming ONDC order: ${receipt.quantity} bags @ ₹${receipt.unitPriceInr}/bag (${
              receipt.routingMode === 'CLUSTER_SWARM'
                ? `Cluster Swarm across ${receipt.shgsRequired} SHGs`
                : 'Single SHG Engine 2 Allocation'
            }). ${
              awaitingPeerCapacity
                ? 'Partner SHG capacity confirmation is required before approval.'
                : 'Ready for leader approval.'
            }`,
          },
        ]);

        setMemberMessages((prev) => [
          ...prev,
          {
            id: `m-ondc-${Date.now() + 3}`,
            direction: 'system',
            senderLabel: 'SakhiFlow ONDC Bridge',
            timestamp: ts,
            text: `Incoming ONDC ${receipt.orderId}: ${receipt.quantity} bags @ ₹${receipt.unitPriceInr}/bag (${
              receipt.routingMode === 'CLUSTER_SWARM'
                ? `Cluster Swarm across ${receipt.shgsRequired} SHGs`
                : 'Single SHG lot'
            }). ${
              awaitingPeerCapacity
                ? 'Waiting for partner SHG capacity confirmations.'
                : 'Awaiting SHG Leader approval.'
            }`,
          },
        ]);
      } catch (error) {
        setAgentActionError(
          error instanceof Error ? error.message : 'Unable to create the ONDC order.'
        );
      }
    },
    [
      ondcListingPrice,
      bagFairPriceFloor,
      ondcCommittedUnits,
      ondcAvailableWomen,
      ondcMemberCapacities,
      ondcCatalogItems,
      activeCraft,
      proposal,
    ]
  );

  const resetOndcBridge = useCallback(() => {
    setOndcCommittedUnits(108);
    setOndcLastOrder(null);
    setOndcBecknCatalog(null);
    setOndcListingPriceState(bagFairPriceFloor);
    setOndcFloorProtectedNotice(false);
    setOndcAvailableWomenState(DEFAULT_ONDC_WORKERS);
    setOndcMemberCapacities(createDefaultOndcMemberCapacities());
  }, [bagFairPriceFloor]);

  const setOndcAvailableWomen = useCallback((count: number) => {
    const safeCount = Math.max(0, Math.min(100, Math.round(count)));
    setOndcAvailableWomenState(safeCount);
    setOndcMemberCapacities((members) => {
      if (safeCount > members.length) {
        const expanded = [...members];
        for (let index = members.length; index < safeCount; index += 1) {
          expanded.push({
            id: `member-${index + 1}`,
            name: `Member ${index + 1}`,
            weeklyCapacity: 12,
            available: true,
          });
        }
        return expanded;
      }
      return members.map((member, index) => ({
        ...member,
        available: index < safeCount,
      }));
    });
  }, []);

  const updateOndcMemberCapacity = useCallback(
    (id: string, updates: { weeklyCapacity?: number; available?: boolean }) => {
      setOndcMemberCapacities((members) => {
        const next = members.map((member) =>
          member.id === id
            ? {
                ...member,
                weeklyCapacity:
                  updates.weeklyCapacity !== undefined
                    ? Math.max(0, Math.min(500, Math.round(updates.weeklyCapacity)))
                    : member.weeklyCapacity,
                available: updates.available ?? member.available,
              }
            : member
        );
        setOndcAvailableWomenState(next.filter((member) => member.available).length);
        return next;
      });
    },
    []
  );

  const addOndcCatalogItem = useCallback(
    (item: Omit<SellableCatalogItem, 'id' | 'floorInr' | 'active'>) => {
      const id = `SHG-ITEM-${Date.now().toString().slice(-6)}`;
      setOndcCatalogItems((items) => [
        ...items,
        {
          ...item,
          id,
          floorInr: bagFairPriceFloor,
          priceInr: Math.max(item.priceInr, bagFairPriceFloor),
          availableQty: Math.max(0, item.availableQty),
          active: true,
        },
      ]);
      void sutraApi.generateOndcCatalog({
        itemId: id,
        fairPriceFloorInr: bagFairPriceFloor,
      });
    },
    [bagFairPriceFloor]
  );

  const updateOndcCatalogItem = useCallback(
    (id: string, updates: Partial<SellableCatalogItem>) => {
      setOndcCatalogItems((items) =>
        items.map((item) =>
          item.id === id
            ? {
                ...item,
                ...updates,
                priceInr: updates.priceInr
                  ? Math.max(item.floorInr, updates.priceInr)
                  : item.priceInr,
                availableQty:
                  updates.availableQty !== undefined
                    ? Math.max(0, updates.availableQty)
                    : item.availableQty,
              }
            : item
        )
      );
    },
    []
  );

  const removeOndcCatalogItem = useCallback((id: string) => {
    setOndcCatalogItems((items) => items.filter((item) => item.id !== id));
  }, []);

  const value: SutraContextValue = {
    page,
    setPage,
    crafts: craftsState,
    activeCraftId,
    activeCraft,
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
    negotiationState,
    leaderDecision,
    proposal,
    agentActionError,
    isEvaluatingOffer,
    modelReview,
    dispatchTermsToLeader,
    approveOrderAsLeader,
    counterOrderAsLeader,
    ondcListingGenerated,
    generateOndcListing,
    ondcListingPrice,
    setOndcListingPrice,
    ondcFloorProtectedNotice,
    ondcCommittedUnits,
    setOndcCommittedUnits,
    ondcLastOrder,
    simulateOndcBulkOrder,
    resetOndcBridge,
    ondcCatalogItems,
    addOndcCatalogItem,
    updateOndcCatalogItem,
    removeOndcCatalogItem,
    ondcAvailableWomen,
    setOndcAvailableWomen,
    ondcMemberCapacities,
    updateOndcMemberCapacity,
    isVarianceModalOpen,
    setIsVarianceModalOpen,
    confirmVarianceAndDispatch,
    activeAgentStage,
    setActiveAgentStage,
    visionMode,
    setVisionMode,
    compareSlider,
    setCompareSlider,
    rawMaterialCost,
    setRawMaterialCost,
    masterDays,
    setMasterDays,
    dailyFairWage,
    setDailyFairWage,
    includeHiddenLabor,
    setIncludeHiddenLabor,
    computedFloor: pricingComputed.floor,
    computedWholesale: pricingComputed.wholesale,
    computedRetail: pricingComputed.retail,
    masterLaborTotal: pricingComputed.masterLaborTotal,
    isPlayingVoice,
    activeVoiceId,
    toggleVoiceNote,
    backendMode,
    isNegotiating,
    ondcBecknCatalog,
    liveVisionOutput,
    pricingRagNorms,
    resetWorkspace,
  };

  return <SutraContext.Provider value={value}>{children}</SutraContext.Provider>;
};

export function useSutra(): SutraContextValue {
  const ctx = useContext(SutraContext);
  if (!ctx) {
    throw new Error('useSutra must be used within SutraProvider');
  }
  return ctx;
}
