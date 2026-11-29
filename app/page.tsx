'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  ConnectWallet,
  Wallet,
  WalletDropdown,
  WalletDropdownLink,
  WalletDropdownDisconnect,
} from '@coinbase/onchainkit/wallet';
import {
  Avatar,
  Name,
  Address,
} from '@coinbase/onchainkit/identity';
import { useAccount, useConnect } from 'wagmi';
import { baseSepolia } from 'wagmi/chains';
import StickyNote from './components/StickyNote';
import StickyNoteContract from './components/StickyNoteContract';
import { useStickyNotes } from './hooks/useStickyNotes';

const colors = ['yellow', 'pink', 'blue', 'green', 'purple'];

const NOTE_ESTIMATE_W = 300;
const NOTE_ESTIMATE_H = 150;

function fitCameraToNotes(
  notes: { x: number; y: number }[],
  viewportWidth: number,
  viewportHeight: number
) {
  if (!notes.length || viewportWidth <= 0 || viewportHeight <= 0) {
    return { x: 0, y: 0, zoom: 1 };
  }

  const minX = Math.min(...notes.map((n) => n.x));
  const maxX = Math.max(...notes.map((n) => n.x)) + NOTE_ESTIMATE_W;
  const minY = Math.min(...notes.map((n) => n.y));
  const maxY = Math.max(...notes.map((n) => n.y)) + NOTE_ESTIMATE_H;
  const contentW = Math.max(maxX - minX, 1);
  const contentH = Math.max(maxY - minY, 1);
  const pad = viewportWidth < 640 ? 20 : 48;
  const availW = Math.max(viewportWidth - pad * 2, 1);
  const availH = Math.max(viewportHeight - pad * 2, 1);
  // Extra 8% zoom-out margin so notes aren't clipped at edges
  const zoom = Math.min(1.1, (availW / contentW) * 0.92, (availH / contentH) * 0.92);
  const clampedZoom = Math.max(0.2, zoom);

  return {
    x: pad + (availW - contentW * clampedZoom) / 2 - minX * clampedZoom,
    y: pad + (availH - contentH * clampedZoom) / 2 - minY * clampedZoom,
    zoom: clampedZoom,
  };
}

export default function App() {
  const { address, isConnected } = useAccount();
  const { connect, connectors } = useConnect();
  const { notes, addNote } = useStickyNotes();
  const [hasMounted, setHasMounted] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newNote, setNewNote] = useState({ content: '', color: 'yellow' });
  const [placementMode, setPlacementMode] = useState(false);
  const [pendingNote, setPendingNote] = useState<{ content: string; color: string; x: number; y: number } | null>(null);
  const [showTransaction, setShowTransaction] = useState(false);
  const [showConnectIntro, setShowConnectIntro] = useState(false);

  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
  const [isPanning, setIsPanning] = useState(false);
  const [lastPanPoint, setLastPanPoint] = useState({ x: 0, y: 0 });
  const boardRef = useRef<HTMLDivElement>(null);
  const connectTriggerRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef(camera);
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const touchPanRef = useRef<{ x: number; y: number } | null>(null);
  const placementModeRef = useRef(placementMode);
  const pendingNoteRef = useRef(pendingNote);
  const lastFitKeyRef = useRef<string>('');

  cameraRef.current = camera;
  placementModeRef.current = placementMode;
  pendingNoteRef.current = pendingNote;

  const notesLayoutKey = notes.map((n) => `${n.id}:${n.x}:${n.y}`).join('|');

  const handleCreateNote = () => {
    if (!isConnected) return;
    setIsCreating(true);
    setNewNote({ content: '', color: 'yellow' });
  };

  const proceedToWalletConnect = () => {
    setShowConnectIntro(false);
    // Prefer Coinbase Smart Wallet (configured first), else first available connector
    const connector =
      connectors.find((c) => c.id === 'coinbaseWalletSDK' || c.name.toLowerCase().includes('coinbase')) ||
      connectors[0];
    if (connector) {
      connect({ connector, chainId: baseSepolia.id });
      return;
    }
    // Fallback: click hidden OnchainKit ConnectWallet if connectors unavailable
    requestAnimationFrame(() => {
      const btn = connectTriggerRef.current?.querySelector('button');
      btn?.click();
    });
  };

  useEffect(() => {
    setHasMounted(true);
  }, []);

  // Fit the board camera when note layout changes so phones see notes in-frame
  useEffect(() => {
    if (!hasMounted || notes.length === 0) return;
    if (lastFitKeyRef.current === notesLayoutKey) return;
    const el = boardRef.current;
    if (!el) return;

    const { width, height } = el.getBoundingClientRect();
    if (width < 8 || height < 8) return;

    setCamera(fitCameraToNotes(notes, width, height));
    lastFitKeyRef.current = notesLayoutKey;
  }, [hasMounted, notes, notesLayoutKey]);

  // Refit on orientation / resize (mobile)
  useEffect(() => {
    if (!hasMounted || notes.length === 0) return;

    const onResize = () => {
      const el = boardRef.current;
      if (!el) return;
      const { width, height } = el.getBoundingClientRect();
      setCamera(fitCameraToNotes(notes, width, height));
    };

    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [hasMounted, notes]);

  const screenToWorld = useCallback((screenX: number, screenY: number) => {
    const cam = cameraRef.current;
    return {
      x: (screenX - cam.x) / cam.zoom,
      y: (screenY - cam.y) / cam.zoom,
    };
  }, []);

  const placePendingAt = useCallback((screenX: number, screenY: number) => {
    const pending = pendingNoteRef.current;
    if (!placementModeRef.current || !pending) return false;
    const worldPos = screenToWorld(screenX, screenY);
    setPendingNote({ ...pending, x: worldPos.x, y: worldPos.y });
    setPlacementMode(false);
    setShowTransaction(true);
    return true;
  }, [screenToWorld]);

  // Non-passive wheel listener (avoids Chrome passive preventDefault warning)
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY;
      const zoomFactor = delta > 0 ? 0.9 : 1.1;
      const prev = cameraRef.current;
      const newZoom = Math.max(0.1, Math.min(3, prev.zoom * zoomFactor));
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      setCamera({
        x: mouseX - (mouseX - prev.x) * (newZoom / prev.zoom),
        y: mouseY - (mouseY - prev.y) * (newZoom / prev.zoom),
        zoom: newZoom,
      });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [hasMounted]);

  // Touch: one-finger pan / place, two-finger pinch zoom
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;

    const touchDistance = (a: Touch, b: Touch) => {
      const dx = a.clientX - b.clientX;
      const dy = a.clientY - b.clientY;
      return Math.hypot(dx, dy);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        touchPanRef.current = null;
        pinchRef.current = {
          distance: touchDistance(e.touches[0], e.touches[1]),
          zoom: cameraRef.current.zoom,
        };
        setIsPanning(false);
        return;
      }

      if (e.touches.length === 1) {
        const t = e.touches[0];
        const rect = el.getBoundingClientRect();
        if (placementModeRef.current && pendingNoteRef.current) {
          placePendingAt(t.clientX - rect.left, t.clientY - rect.top);
          return;
        }
        touchPanRef.current = { x: t.clientX, y: t.clientY };
        setIsPanning(true);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchRef.current) {
        e.preventDefault();
        const dist = touchDistance(e.touches[0], e.touches[1]);
        const scale = dist / Math.max(pinchRef.current.distance, 1);
        const newZoom = Math.max(0.1, Math.min(3, pinchRef.current.zoom * scale));
        const rect = el.getBoundingClientRect();
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
        const prev = cameraRef.current;
        setCamera({
          x: midX - (midX - prev.x) * (newZoom / prev.zoom),
          y: midY - (midY - prev.y) * (newZoom / prev.zoom),
          zoom: newZoom,
        });
        return;
      }

      if (e.touches.length === 1 && touchPanRef.current) {
        e.preventDefault();
        const t = e.touches[0];
        const deltaX = t.clientX - touchPanRef.current.x;
        const deltaY = t.clientY - touchPanRef.current.y;
        touchPanRef.current = { x: t.clientX, y: t.clientY };
        setCamera((prev) => ({
          ...prev,
          x: prev.x + deltaX,
          y: prev.y + deltaY,
        }));
      }
    };

    const endGestures = () => {
      pinchRef.current = null;
      touchPanRef.current = null;
      setIsPanning(false);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', endGestures);
    el.addEventListener('touchcancel', endGestures);

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', endGestures);
      el.removeEventListener('touchcancel', endGestures);
    };
  }, [hasMounted, placePendingAt]);

  if (!hasMounted) {
    return (
      <div className="fixed inset-0 bg-white flex items-center justify-center px-6">
        <div className="text-center max-w-full">
          <div className="w-16 h-16 sm:w-20 sm:h-20 mx-auto mb-6 sm:mb-8 bg-black rounded-lg flex items-center justify-center">
            <svg className="w-8 h-8 sm:w-10 sm:h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
          </div>
          <h1 className="text-3xl sm:text-5xl font-bold text-black mb-3 tracking-tight">
            StickyChain
          </h1>
          <p className="text-gray-500 text-base sm:text-lg">Loading...</p>
        </div>
      </div>
    );
  }

  const handleSaveNote = () => {
    if (newNote.content.trim()) {
      setPendingNote({
        content: newNote.content,
        color: newNote.color,
        x: 0,
        y: 0
      });
      setIsCreating(false);
      setPlacementMode(true);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (placementMode && pendingNote) {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      placePendingAt(e.clientX - rect.left, e.clientY - rect.top);
      return;
    }

    if (e.button === 0) {
      e.preventDefault();
      setIsPanning(true);
      setLastPanPoint({ x: e.clientX, y: e.clientY });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      const deltaX = e.clientX - lastPanPoint.x;
      const deltaY = e.clientY - lastPanPoint.y;

      setCamera(prev => ({
        ...prev,
        x: prev.x + deltaX,
        y: prev.y + deltaY
      }));

      setLastPanPoint({ x: e.clientX, y: e.clientY });
    }
  };

  const handleMouseUp = () => {
    setIsPanning(false);
  };

  const handleTransactionSuccess = () => {
    if (pendingNote) {
      addNote({
        content: pendingNote.content,
        x: pendingNote.x,
        y: pendingNote.y,
        color: pendingNote.color,
        author: address || 'Unknown'
      });
    }
    setPendingNote(null);
    setShowTransaction(false);
    setNewNote({ content: '', color: 'yellow' });
  };

  const handleTransactionError = () => {
    setShowTransaction(false);
    setPlacementMode(true);
  };

  const fitBoard = () => {
    const el = boardRef.current;
    if (!el || notes.length === 0) return;
    const { width, height } = el.getBoundingClientRect();
    setCamera(fitCameraToNotes(notes, width, height));
  };

  return (
    <div className="min-h-[100dvh] max-w-[100vw] bg-white relative overflow-hidden">
      <header className="absolute top-0 left-0 right-0 z-10 px-3 py-2.5 sm:p-6 border-b border-gray-200/50 bg-white/80 backdrop-blur-md pt-[max(0.625rem,env(safe-area-inset-top))]">
        <div className="flex justify-between items-center gap-2 min-w-0">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-10 sm:h-10 shrink-0 bg-gradient-to-br from-gray-900 to-black rounded-lg sm:rounded-xl shadow-lg flex items-center justify-center">
              <svg className="w-4 h-4 sm:w-5 sm:h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
              </svg>
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-2xl font-bold text-gray-900 truncate leading-tight">
                StickyChain
              </h1>
              <p className="hidden sm:block text-sm text-gray-500 font-medium">Permanent notes on the blockchain</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-4 shrink-0">
            {isConnected && (
              <button
                onClick={handleCreateNote}
                className="bg-black hover:bg-gray-800 text-white font-semibold px-2.5 py-2 sm:px-6 sm:py-3 rounded-lg sm:rounded-xl transition-all duration-200 flex items-center gap-1.5 sm:gap-2 shadow-lg hover:shadow-xl sm:hover:scale-105"
                aria-label="New Note"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
                <span className="text-sm sm:text-base">
                  <span className="sm:hidden">New</span>
                  <span className="hidden sm:inline">New Note</span>
                </span>
              </button>
            )}
            <div className="header-wallet">
              {isConnected ? (
                <Wallet>
                  <ConnectWallet
                    className="border border-gray-200 hover:border-gray-300 rounded-lg px-2 py-1.5 sm:px-3 sm:py-2 transition-colors bg-white text-gray-900 min-w-0 max-w-[42vw] sm:max-w-none"
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2 text-black min-w-0">
                      <Avatar className="h-5 w-5 border border-gray-300 rounded-full bg-gray-100 shrink-0" />
                      <Name className="text-black font-medium text-xs sm:text-sm truncate max-w-[5.5rem] sm:max-w-[10rem]" />
                    </div>
                  </ConnectWallet>
                  <WalletDropdown className="bg-transparent border-none shadow-none rounded-none overflow-visible w-[min(320px,calc(100vw-1.5rem))] max-w-[calc(100vw-1.5rem)]">
                    <div className="p-4 sm:p-6 border-b border-gray-700">
                      {address && (
                        <div className="flex items-center gap-3 w-full min-w-0">
                          <Avatar
                            address={address}
                            chain={baseSepolia}
                            className="h-10 w-10 sm:h-12 sm:w-12 border-2 border-gray-600 rounded-full shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <Name
                              address={address}
                              chain={baseSepolia}
                              className="text-base sm:text-lg font-bold text-white block truncate"
                            />
                            <Address
                              address={address}
                              className="text-xs sm:text-sm text-gray-300 font-mono block truncate"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                    <WalletDropdownLink
                      icon="wallet"
                      href="https://keys.coinbase.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:bg-gray-800 text-white hover:text-blue-300 font-semibold flex items-center gap-3 px-4 sm:px-6 py-3 transition-colors border-b border-gray-700"
                    >
                      Manage Wallet
                    </WalletDropdownLink>
                    <WalletDropdownDisconnect className="hover:bg-gray-800 text-red-300 hover:text-red-200 font-semibold flex items-center gap-3 px-4 sm:px-6 py-3 transition-colors" />
                  </WalletDropdown>
                </Wallet>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setShowConnectIntro(true)}
                    className="border border-gray-200 hover:border-gray-300 rounded-lg px-2 py-1.5 sm:px-3 sm:py-2 transition-colors bg-white text-gray-900 min-w-0 max-w-[42vw] sm:max-w-none font-medium text-xs sm:text-sm whitespace-nowrap"
                  >
                    <span className="sm:hidden">Connect</span>
                    <span className="hidden sm:inline">Connect wallet</span>
                  </button>
                  {/* Hidden OnchainKit trigger — Wagmi/OnchainKit connect after intro */}
                  <div
                    ref={connectTriggerRef}
                    className="fixed left-[-9999px] top-0 opacity-0 pointer-events-none"
                    aria-hidden="true"
                  >
                    <Wallet>
                      <ConnectWallet disconnectedLabel="Connect wallet" />
                    </Wallet>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {showConnectIntro && (
        <div
          className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="connect-intro-title"
        >
          <div className="bg-white border border-gray-200 rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 w-full sm:w-[22rem] max-w-[100vw] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <h2 id="connect-intro-title" className="text-lg font-bold text-gray-900 mb-2">
              Before you connect
            </h2>
            <p className="text-sm text-gray-600 mb-3 leading-snug">
              Connect your wallet to use testnet and add a note.
            </p>
            <div
              className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 mb-5 text-xs font-medium text-gray-800"
              title="Base Sepolia testnet"
            >
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
                <circle cx="8" cy="8" r="8" fill="#0052FF" />
                <circle cx="8" cy="8" r="3.2" fill="none" stroke="#fff" strokeWidth="2" />
                <rect x="8" y="6.5" width="5" height="3" fill="#0052FF" />
              </svg>
              <span>Base Sepolia</span>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowConnectIntro(false)}
                className="w-full sm:w-auto px-5 py-2.5 text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded-xl transition-colors font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={proceedToWalletConnect}
                className="w-full sm:w-auto px-5 py-2.5 bg-black hover:bg-gray-800 text-white rounded-xl transition-colors font-medium"
              >
                Connect wallet
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="pt-[3.25rem] sm:pt-20 h-[100dvh] relative bg-gradient-to-br from-gray-50 to-gray-100 overflow-hidden">
        <div
          ref={boardRef}
          className={`w-full h-full relative overflow-hidden touch-none ${placementMode ? 'cursor-crosshair' : isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >

          {placementMode && (
            <div className="absolute top-3 sm:top-8 left-1/2 -translate-x-1/2 w-[min(92vw,28rem)] bg-black/80 backdrop-blur-md text-white px-4 py-2.5 sm:px-6 sm:py-3 rounded-xl z-30 shadow-xl">
              <div className="flex items-center gap-2 justify-center text-center">
                <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse shrink-0"></div>
                <span className="font-medium text-sm sm:text-base">Tap anywhere to place your note</span>
              </div>
            </div>
          )}

          {/* Board chrome: fit / zoom hint */}
          <div className="absolute bottom-3 right-3 sm:bottom-6 sm:right-6 z-20 flex gap-2">
            <button
              type="button"
              onClick={fitBoard}
              aria-label="Fit board"
              title="Fit board"
              className="bg-white/90 border border-gray-200 text-gray-800 p-2.5 rounded-lg shadow-md hover:bg-white inline-flex items-center justify-center"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 9V5a1 1 0 011-1h4M20 9V5a1 1 0 00-1-1h-4M4 15v4a1 1 0 001 1h4M20 15v4a1 1 0 01-1 1h-4" />
              </svg>
            </button>
          </div>

          {/* Empty State */}
          {notes.length === 0 && !placementMode && (
            <div className="absolute inset-0 flex items-center justify-center px-4">
              <div className="text-center max-w-md mx-auto">
                <div className="w-16 h-16 sm:w-24 sm:h-24 mx-auto mb-4 sm:mb-6 bg-gradient-to-br from-gray-200 to-gray-300 rounded-2xl flex items-center justify-center">
                  <svg className="w-8 h-8 sm:w-10 sm:h-10 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                  </svg>
                </div>
                <h3 className="text-lg sm:text-xl font-semibold text-gray-800 mb-2">No notes yet</h3>
                <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
                  {isConnected
                    ? 'Create your first permanent sticky note on the blockchain. Once created, it will live here forever.'
                    : 'Browse the board freely. Connect your wallet in the top right when you want to add a permanent note.'}
                </p>
              </div>
            </div>
          )}

          {/* Camera transform container */}
          <div
            style={{
              transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
              transformOrigin: '0 0',
              width: '100%',
              height: '100%',
              position: 'relative'
            }}
          >
            {/* Grid background */}
            <div
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage: `
                  linear-gradient(to right, #e5e7eb 1px, transparent 1px),
                  linear-gradient(to bottom, #e5e7eb 1px, transparent 1px)
                `,
                backgroundSize: `${50 * camera.zoom}px ${50 * camera.zoom}px`,
                backgroundPosition: `${camera.x % (50 * camera.zoom)}px ${camera.y % (50 * camera.zoom)}px`
              }}
            />

            {notes.map((note) => (
              <StickyNote
                key={note.id}
                id={note.id}
                content={note.content}
                x={note.x}
                y={note.y}
                author={note.author}
                color={note.color}
              />
            ))}
          </div>

          {isCreating && (
            <div className="absolute inset-0 bg-black/30 backdrop-blur-sm flex items-end sm:items-center justify-center z-20 p-0 sm:p-4">
              <div className="bg-white border border-gray-200 rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-8 w-full sm:w-[480px] max-w-[100vw] sm:max-w-[90vw] max-h-[min(92dvh,40rem)] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                <h3 className="text-xl sm:text-2xl font-bold mb-4 sm:mb-6 text-gray-900">Create New Note</h3>

                <div className="mb-5 sm:mb-6">
                  <label className="block text-sm font-semibold text-gray-700 mb-3">Choose Color</label>
                  <div className="flex gap-2.5 sm:gap-3 justify-center flex-wrap">
                    {colors.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setNewNote({ ...newNote, color })}
                        className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl border-3 transition-all duration-200 transform hover:scale-110 ${
                          newNote.color === color ? 'border-gray-800 scale-110 shadow-lg' : 'border-gray-300 hover:border-gray-500'
                        } ${
                          color === 'yellow' ? 'bg-yellow-300 shadow-yellow-200/50' :
                          color === 'pink' ? 'bg-pink-300 shadow-pink-200/50' :
                          color === 'blue' ? 'bg-blue-300 shadow-blue-200/50' :
                          color === 'green' ? 'bg-green-300 shadow-green-200/50' :
                          'bg-purple-300 shadow-purple-200/50'
                        }`}
                        title={`${color.charAt(0).toUpperCase() + color.slice(1)} note`}
                      >
                        {newNote.color === color && (
                          <svg className="w-6 h-6 text-gray-800 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                          </svg>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mb-5 sm:mb-6">
                  <label className="block text-sm font-semibold text-gray-700 mb-3">Your Message</label>
                  <textarea
                    value={newNote.content}
                    onChange={(e) => setNewNote({ ...newNote, content: e.target.value.slice(0, 280) })}
                    placeholder="Write your permanent message here..."
                    className="w-full h-28 sm:h-32 p-3 sm:p-4 border-2 border-gray-200 rounded-xl resize-none focus:outline-none focus:border-gray-800 transition-colors text-gray-900 placeholder-gray-500 font-medium leading-relaxed text-base"
                    autoFocus
                  />
                  <div className="flex justify-between items-start gap-3 mt-2">
                    <span className="text-xs text-gray-500 leading-snug">
                      This note will be permanent on the blockchain
                    </span>
                    <span className="text-xs text-gray-400 shrink-0">
                      {newNote.content.length}/280
                    </span>
                  </div>
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setIsCreating(false)}
                    className="w-full sm:w-auto px-6 py-3 text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded-xl transition-colors font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveNote}
                    className="w-full sm:w-auto px-8 py-3 bg-black hover:bg-gray-800 text-white rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium shadow-lg flex items-center justify-center gap-2"
                    disabled={!newNote.content.trim()}
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Place Note
                  </button>
                </div>
              </div>
            </div>
          )}

          {showTransaction && pendingNote && (
            <div className="absolute inset-0 bg-black/30 backdrop-blur-sm flex items-end sm:items-center justify-center z-20 p-0 sm:p-4">
              <div className="bg-white border border-gray-200 rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-8 w-full sm:w-[480px] max-w-[100vw] sm:max-w-[90vw] max-h-[min(92dvh,40rem)] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                <h3 className="text-xl sm:text-2xl font-bold mb-4 sm:mb-6 text-gray-900">Confirm Blockchain Transaction</h3>

                <div className="mb-5 sm:mb-6">
                  <div className="flex justify-center">
                    <div className={`p-4 rounded-xl shadow-xl border-2 max-w-xs w-full ${
                      pendingNote.color === 'yellow' ? 'bg-yellow-300 border-yellow-400 shadow-yellow-200/50' :
                      pendingNote.color === 'pink' ? 'bg-pink-300 border-pink-400 shadow-pink-200/50' :
                      pendingNote.color === 'blue' ? 'bg-blue-300 border-blue-400 shadow-blue-200/50' :
                      pendingNote.color === 'green' ? 'bg-green-300 border-green-400 shadow-green-200/50' :
                      'bg-purple-300 border-purple-400 shadow-purple-200/50'
                    }`} style={{
                      boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)'
                    }}>
                      <div className="text-sm text-gray-800 whitespace-pre-wrap mb-3 font-medium leading-relaxed break-words">
                        {pendingNote.content}
                      </div>
                      <div className="text-xs text-gray-600 font-mono bg-black/5 px-2 py-1 rounded-md truncate">
                        by {address ? `${address.slice(0, 6)}...${address.slice(-4)}` : 'Unknown'}
                      </div>
                    </div>
                  </div>
                </div>

                <StickyNoteContract
                  content={pendingNote.content}
                  x={Math.round(pendingNote.x)}
                  y={Math.round(pendingNote.y)}
                  color={pendingNote.color}
                  onSuccess={handleTransactionSuccess}
                  onError={handleTransactionError}
                />
                <button
                  type="button"
                  onClick={() => setShowTransaction(false)}
                  className="w-full mt-4 px-6 py-3 text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded-xl transition-colors font-medium"
                >
                  Cancel Transaction
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
      <style jsx>{`
        @keyframes fade-in {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fade-in {
          animation: fade-in 0.6s ease-out;
        }
      `}</style>
    </div>
  );
}
