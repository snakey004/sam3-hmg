'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Upload, Type, Square, MousePointer2, Video, Settings, Trash2,
  Plus, Minus, ChevronRight, Loader2, AlertCircle, Eye, EyeOff,
  Play, Pause,
} from 'lucide-react';

// ---------- API helper ----------
const apiCall = async (baseUrl: string, path: string, opts: RequestInit = {}) => {
  const url = baseUrl.replace(/\/$/, '') + path;
  const res = await fetch(url, {
    ...opts,
    headers: {
      'ngrok-skip-browser-warning': 'true',
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${res.status}: ${text || res.statusText}`);
  }
  const ct = res.headers.get('content-type') || '';
  return ct.includes('json') ? res.json() : res.blob();
};

const PALETTE = [
  '#FFD60A', '#FF6B6B', '#4ECDC4', '#A78BFA', '#FB7185',
  '#34D399', '#FBBF24', '#60A5FA', '#F472B6', '#22D3EE',
];

interface Instance {
  id: number;
  score: number;
  bbox: [number, number, number, number];
  area: number;
  mask_png: string;
}

interface ExBox { x1: number; y1: number; x2: number; y2: number; positive: boolean; }
interface Pt { x: number; y: number; label: 0 | 1; }

export default function HMGEditor() {
  // Connection
  const [backendUrl, setBackendUrl] = useState('');
  const [health, setHealth] = useState<any>(null);
  const [showSettings, setShowSettings] = useState(true);

  // Mode
  const [mode, setMode] = useState<'image' | 'video'>('image');
  const [promptType, setPromptType] = useState<'text' | 'exemplar' | 'points'>('text');

  // Image state
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageDims, setImageDims] = useState({ w: 0, h: 0 });

  // Prompts
  const [textPrompt, setTextPrompt] = useState('');
  const [threshold, setThreshold] = useState(0.5);
  const [exemplarBoxes, setExemplarBoxes] = useState<ExBox[]>([]);
  const [points, setPoints] = useState<Pt[]>([]);
  const [pointPolarity, setPointPolarity] = useState<0 | 1>(1);
  const [drawing, setDrawing] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);

  // Results
  const [instances, setInstances] = useState<Instance[]>([]);
  const [showOverlay, setShowOverlay] = useState(true);
  const [hoveredInst, setHoveredInst] = useState<number | null>(null);

  // Video state
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [videoMeta, setVideoMeta] = useState<{ n_frames: number; fps: number } | null>(null);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [videoFrames, setVideoFrames] = useState<Record<number, Instance[]>>({});
  const [playing, setPlaying] = useState(false);

  // UI
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('Idle');

  const imgRef = useRef<HTMLImageElement>(null);
  const playTimerRef = useRef<any>(null);

  // Persist backend URL
  useEffect(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('hmg_backend_url') : null;
    if (saved) setBackendUrl(saved);
  }, []);
  useEffect(() => {
    if (backendUrl && typeof window !== 'undefined') {
      localStorage.setItem('hmg_backend_url', backendUrl);
    }
  }, [backendUrl]);

  const checkHealth = async () => {
    setError(null);
    try {
      const h = await apiCall(backendUrl, '/health');
      setHealth(h);
      setStatus(`Connected · ${h.device.toUpperCase()}${h.gpu_name ? ' · ' + h.gpu_name : ''}`);
    } catch (e: any) {
      setHealth(null);
      setError(`Connection failed: ${e.message}`);
      setStatus('Disconnected');
    }
  };

  const onImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setImageFile(f);
    setInstances([]);
    setExemplarBoxes([]);
    setPoints([]);
    const url = URL.createObjectURL(f);
    setImageUrl(url);
    const img = new window.Image();
    img.onload = () => setImageDims({ w: img.width, h: img.height });
    img.src = url;
  };

  const onVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setVideoFile(f);
    setSessionId(null);
    setVideoFrames({});
    setCurrentFrame(0);

    if (!backendUrl) {
      setError('Connect to a backend first');
      return;
    }

    setLoading(true);
    setStatus('Uploading video and extracting frames...');
    try {
      const fd = new FormData();
      fd.append('video', f);
      const res = await apiCall(backendUrl, '/video/init', { method: 'POST', body: fd });
      setSessionId(res.session_id);
      setVideoMeta(res);
      setStatus(`Video ready · ${res.n_frames} frames @ ${res.fps.toFixed(1)} fps`);
    } catch (err: any) {
      setError(err.message);
      setStatus('Video upload failed');
    } finally {
      setLoading(false);
    }
  };

  const getCanvasCoords = (e: React.MouseEvent) => {
    if (!imgRef.current) return { x: 0, y: 0 };
    const rect = imgRef.current.getBoundingClientRect();
    const sx = imageDims.w / rect.width;
    const sy = imageDims.h / rect.height;
    return {
      x: (e.clientX - rect.left) * sx,
      y: (e.clientY - rect.top) * sy,
    };
  };

  const onImageClick = (e: React.MouseEvent) => {
    if (loading || mode !== 'image') return;
    if (promptType === 'points') {
      const { x, y } = getCanvasCoords(e);
      setPoints([...points, { x, y, label: pointPolarity }]);
    }
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (mode !== 'image' || promptType !== 'exemplar' || loading) return;
    const { x, y } = getCanvasCoords(e);
    setDrawing({ x1: x, y1: y, x2: x, y2: y });
  };
  const onMouseMove = (e: React.MouseEvent) => {
    if (!drawing) return;
    const { x, y } = getCanvasCoords(e);
    setDrawing({ ...drawing, x2: x, y2: y });
  };
  const onMouseUp = () => {
    if (!drawing) return;
    const b = drawing;
    if (Math.abs(b.x2 - b.x1) > 5 && Math.abs(b.y2 - b.y1) > 5) {
      setExemplarBoxes([
        ...exemplarBoxes,
        {
          x1: Math.min(b.x1, b.x2), y1: Math.min(b.y1, b.y2),
          x2: Math.max(b.x1, b.x2), y2: Math.max(b.y1, b.y2),
          positive: pointPolarity === 1,
        },
      ]);
    }
    setDrawing(null);
  };

  const runImageSegment = async () => {
    if (!imageFile) { setError('Upload an image first'); return; }
    setError(null);
    setLoading(true);
    setStatus('Running SAM 3...');
    try {
      const fd = new FormData();
      fd.append('image', imageFile);
      let endpoint;
      if (promptType === 'text') {
        if (!textPrompt.trim()) throw new Error('Enter a text prompt');
        fd.append('text', textPrompt);
        fd.append('threshold', String(threshold));
        endpoint = '/image/segment_text';
      } else if (promptType === 'exemplar') {
        if (exemplarBoxes.length === 0) throw new Error('Draw at least one exemplar box');
        fd.append('boxes_json', JSON.stringify(exemplarBoxes));
        fd.append('threshold', String(threshold));
        endpoint = '/image/segment_exemplar';
      } else {
        if (points.length === 0) throw new Error('Click at least one point');
        fd.append('points_json', JSON.stringify(points.map(p => [p.x, p.y, p.label])));
        fd.append('box_json', 'null');
        endpoint = '/image/segment_points';
      }
      const res = await apiCall(backendUrl, endpoint, { method: 'POST', body: fd });
      setInstances(res.instances || []);
      setStatus(`Found ${res.instances?.length || 0} instance${res.instances?.length === 1 ? '' : 's'}`);
    } catch (err: any) {
      setError(err.message);
      setStatus('Failed');
    } finally {
      setLoading(false);
    }
  };

  const runVideoSegment = async () => {
    if (!sessionId) { setError('Upload a video first'); return; }
    setError(null);
    setLoading(true);
    setStatus('Tracking across all frames...');
    try {
      const fd = new FormData();
      fd.append('session_id', sessionId);
      if (promptType === 'text') {
        if (!textPrompt.trim()) throw new Error('Enter a text prompt');
        fd.append('text', textPrompt);
        fd.append('threshold', String(threshold));
        const res = await apiCall(backendUrl, '/video/segment_text', { method: 'POST', body: fd });
        setVideoFrames(res.frames || {});
        setStatus(`Tracked across ${Object.keys(res.frames || {}).length} frames`);
      } else if (promptType === 'points') {
        if (points.length === 0) throw new Error('Click at least one point on the current frame');
        fd.append('frame_idx', String(currentFrame));
        fd.append('obj_id', '1');
        fd.append('points_json', JSON.stringify(points.map(p => [p.x, p.y, p.label])));
        fd.append('box_json', 'null');
        fd.append('propagate', 'true');
        const res = await apiCall(backendUrl, '/video/segment_clicks', { method: 'POST', body: fd });
        setVideoFrames(res.frames || {});
        setStatus(`Tracked through video`);
      } else {
        throw new Error('Exemplar mode is image-only — use text or clicks for video');
      }
    } catch (err: any) {
      setError(err.message);
      setStatus('Failed');
    } finally {
      setLoading(false);
    }
  };

  const clearPrompts = () => {
    setExemplarBoxes([]);
    setPoints([]);
    setInstances([]);
    setVideoFrames({});
  };

  // Video playback
  useEffect(() => {
    if (playing && videoMeta) {
      playTimerRef.current = setInterval(() => {
        setCurrentFrame(f => {
          if (f >= videoMeta.n_frames - 1) { setPlaying(false); return f; }
          return f + 1;
        });
      }, 1000 / Math.min(videoMeta.fps, 15));
    }
    return () => clearInterval(playTimerRef.current);
  }, [playing, videoMeta]);

  const displayedInstances: Instance[] = mode === 'video'
    ? (videoFrames[currentFrame] || [])
    : instances;

  // ---------- UI primitives ----------
  const Tab = ({ active, onClick, icon: Icon, label, sub }: any) => (
    <button
      onClick={onClick}
      className={`w-full flex flex-col items-start gap-0.5 px-4 py-3 transition-all border-l-2 text-left ${
        active
          ? 'border-yellow-300 bg-zinc-900 text-zinc-100'
          : 'border-transparent text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900/50'
      }`}
    >
      <div className="flex items-center gap-2">
        <Icon size={14} strokeWidth={1.5} />
        <span className="text-[11px] tracking-[0.2em] uppercase font-medium">{label}</span>
      </div>
      {sub && <span className="text-[10px] text-zinc-600 ml-6">{sub}</span>}
    </button>
  );

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100"
         style={{ fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace' }}>

      {/* Top bar */}
      <header className="border-b border-zinc-900 px-6 py-3 flex items-center justify-between">
        <div className="flex items-baseline gap-3">
          <span className="text-[10px] tracking-[0.3em] text-zinc-600 uppercase">Concept Segmentation</span>
          <h1 className="text-base font-semibold tracking-tight">
            <span className="text-yellow-300">HMG</span>
            <span className="text-zinc-300 ml-1.5">Editor</span>
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-[10px] tracking-wider uppercase text-zinc-500">
            <div className={`w-1.5 h-1.5 rounded-full ${health ? 'bg-emerald-400' : 'bg-zinc-700'}`} />
            {status}
          </div>
          <button
            onClick={() => setShowSettings(!showSettings)}
            className="p-1.5 hover:bg-zinc-900 rounded text-zinc-500 hover:text-zinc-300"
          >
            <Settings size={14} />
          </button>
        </div>
      </header>

      {/* Settings */}
      {showSettings && (
        <div className="border-b border-zinc-900 px-6 py-4 bg-zinc-950">
          <div className="flex items-end gap-3 max-w-4xl">
            <div className="flex-1">
              <label className="text-[10px] tracking-[0.2em] uppercase text-zinc-500 block mb-1.5">
                Backend URL (Colab + ngrok)
              </label>
              <input
                type="text"
                value={backendUrl}
                onChange={e => setBackendUrl(e.target.value)}
                placeholder="https://xxxx-xx-xx-xxx-xxx.ngrok-free.app"
                className="w-full bg-zinc-900 border border-zinc-800 px-3 py-2 text-sm focus:outline-none focus:border-yellow-300/40 placeholder-zinc-700"
              />
            </div>
            <button
              onClick={checkHealth}
              disabled={!backendUrl}
              className="px-4 py-2 text-[11px] tracking-[0.2em] uppercase bg-yellow-300 text-zinc-950 hover:bg-yellow-200 disabled:bg-zinc-800 disabled:text-zinc-600 transition-colors font-medium"
            >
              Connect
            </button>
          </div>
          {health && (
            <div className="mt-2 text-[10px] text-zinc-600">
              Device: {health.device} · CUDA: {String(health.cuda)} · Image model: {health.image_loaded ? 'loaded' : 'cold'} · Video model: {health.video_loaded ? 'loaded' : 'cold'}
            </div>
          )}
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-red-950/30 border-b border-red-900/50 px-6 py-2 text-xs text-red-300 flex items-center gap-2">
          <AlertCircle size={14} />
          {error}
          <button onClick={() => setError(null)} className="ml-auto text-red-400 hover:text-red-200">×</button>
        </div>
      )}

      {/* Main */}
      <div className="grid grid-cols-[200px_1fr_280px] min-h-[calc(100vh-120px)]">

        {/* LEFT */}
        <aside className="border-r border-zinc-900 py-2">
          <div className="px-4 py-2 text-[10px] tracking-[0.25em] uppercase text-zinc-700">Input</div>
          <Tab active={mode === 'image'} onClick={() => { setMode('image'); clearPrompts(); }} icon={Upload} label="Image" sub="single frame" />
          <Tab active={mode === 'video'} onClick={() => { setMode('video'); clearPrompts(); }} icon={Video} label="Video" sub="track masklets" />

          <div className="px-4 py-2 mt-4 text-[10px] tracking-[0.25em] uppercase text-zinc-700">Prompt</div>
          <Tab active={promptType === 'text'} onClick={() => setPromptType('text')} icon={Type} label="Text" sub="PCS · open vocab" />
          <Tab active={promptType === 'exemplar'} onClick={() => setPromptType('exemplar')} icon={Square} label="Exemplar" sub="PCS · draw box" />
          <Tab active={promptType === 'points'} onClick={() => setPromptType('points')} icon={MousePointer2} label="Clicks" sub="PVS · single inst" />

          <div className="px-4 py-2 mt-4 text-[10px] tracking-[0.25em] uppercase text-zinc-700">Display</div>
          <button
            onClick={() => setShowOverlay(!showOverlay)}
            className="w-full text-left px-4 py-2 text-[11px] tracking-[0.2em] uppercase text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900/50 flex items-center gap-2"
          >
            {showOverlay ? <Eye size={14} /> : <EyeOff size={14} />}
            Overlay
          </button>
        </aside>

        {/* CENTER */}
        <main className="bg-zinc-950 relative flex flex-col">
          {!imageUrl && mode === 'image' && (
            <UploadDrop onUpload={onImageUpload} accept="image/*" label="Drop image" sub="JPEG · PNG · WebP" />
          )}
          {!videoFile && mode === 'video' && (
            <UploadDrop onUpload={onVideoUpload} accept="video/*" label="Drop video" sub="MP4 · short clips work best" />
          )}

          {mode === 'image' && imageUrl && (
            <div className="flex-1 flex items-center justify-center p-6 relative overflow-auto">
              <div className="relative inline-block max-w-full max-h-full"
                   onMouseDown={onMouseDown}
                   onMouseMove={onMouseMove}
                   onMouseUp={onMouseUp}
                   onMouseLeave={onMouseUp}
                   onClick={onImageClick}
                   style={{ cursor: promptType !== 'text' ? 'crosshair' : 'default' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img ref={imgRef} src={imageUrl} alt="" className="block max-w-full max-h-[75vh] select-none pointer-events-none" />
                <Overlay
                  imgRef={imgRef}
                  imageDims={imageDims}
                  instances={showOverlay ? displayedInstances : []}
                  hoveredInst={hoveredInst}
                  exemplarBoxes={exemplarBoxes}
                  drawing={drawing}
                  points={points}
                />
              </div>
            </div>
          )}

          {mode === 'video' && sessionId && backendUrl && (
            <div className="flex-1 flex flex-col">
              <div className="flex-1 flex items-center justify-center p-6 relative">
                <div className="relative inline-block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    ref={imgRef}
                    src={`${backendUrl.replace(/\/$/, '')}/video/frame/${sessionId}/${currentFrame}`}
                    alt=""
                    className="block max-w-full max-h-[65vh] select-none"
                    onLoad={(e) => {
                      const t = e.target as HTMLImageElement;
                      setImageDims({ w: t.naturalWidth, h: t.naturalHeight });
                    }}
                    onClick={onImageClick}
                    style={{ cursor: promptType === 'points' ? 'crosshair' : 'default' }}
                  />
                  <Overlay
                    imgRef={imgRef}
                    imageDims={imageDims}
                    instances={showOverlay ? displayedInstances : []}
                    hoveredInst={hoveredInst}
                    exemplarBoxes={[]}
                    drawing={null}
                    points={points}
                  />
                </div>
              </div>
              <div className="border-t border-zinc-900 px-6 py-3 bg-zinc-950">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setPlaying(!playing)}
                    className="p-1.5 bg-yellow-300 text-zinc-950 hover:bg-yellow-200"
                  >
                    {playing ? <Pause size={14} /> : <Play size={14} />}
                  </button>
                  <span className="text-[10px] tracking-wider text-zinc-500 tabular-nums">
                    {String(currentFrame).padStart(4, '0')} / {String(videoMeta?.n_frames || 0).padStart(4, '0')}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={(videoMeta?.n_frames || 1) - 1}
                    value={currentFrame}
                    onChange={e => { setCurrentFrame(Number(e.target.value)); setPlaying(false); }}
                    className="flex-1 accent-yellow-300"
                  />
                </div>
                <div className="mt-2 flex gap-px h-1.5">
                  {Array.from({ length: Math.min(videoMeta?.n_frames || 0, 100) }).map((_, i) => {
                    const fi = Math.floor(i * ((videoMeta?.n_frames || 1) / Math.min(videoMeta?.n_frames || 1, 100)));
                    const has = (videoFrames[fi]?.length || 0) > 0;
                    return <div key={i} className={`flex-1 ${has ? 'bg-yellow-300/60' : 'bg-zinc-900'}`} />;
                  })}
                </div>
              </div>
            </div>
          )}

          {loading && (
            <div className="absolute inset-0 bg-zinc-950/80 backdrop-blur-sm flex items-center justify-center pointer-events-none">
              <div className="flex flex-col items-center gap-2">
                <Loader2 className="animate-spin text-yellow-300" size={28} />
                <div className="text-[10px] tracking-[0.2em] uppercase text-zinc-400">{status}</div>
              </div>
            </div>
          )}
        </main>

        {/* RIGHT */}
        <aside className="border-l border-zinc-900 flex flex-col">
          <div className="px-4 py-3 border-b border-zinc-900">
            <div className="text-[10px] tracking-[0.25em] uppercase text-zinc-700 mb-3">
              {promptType} prompt
            </div>

            {promptType === 'text' && (
              <div className="space-y-3">
                <input
                  type="text"
                  value={textPrompt}
                  onChange={e => setTextPrompt(e.target.value)}
                  placeholder='e.g. "yellow school bus"'
                  className="w-full bg-zinc-900 border border-zinc-800 px-3 py-2 text-sm focus:outline-none focus:border-yellow-300/40 placeholder-zinc-700"
                />
                <div>
                  <div className="flex items-center justify-between text-[10px] tracking-wider uppercase text-zinc-600 mb-1">
                    <span>Threshold</span>
                    <span className="text-zinc-400 tabular-nums">{threshold.toFixed(2)}</span>
                  </div>
                  <input
                    type="range" min={0.1} max={0.95} step={0.05}
                    value={threshold} onChange={e => setThreshold(Number(e.target.value))}
                    className="w-full accent-yellow-300"
                  />
                </div>
              </div>
            )}

            {promptType === 'exemplar' && (
              <div className="space-y-2 text-xs">
                <p className="text-zinc-500 leading-relaxed">
                  Drag on the image to draw a box around an example. SAM 3 will find every matching instance.
                </p>
                <div className="flex gap-1">
                  <button
                    onClick={() => setPointPolarity(1)}
                    className={`flex-1 py-1.5 text-[10px] tracking-wider uppercase border ${pointPolarity === 1 ? 'border-emerald-400/50 bg-emerald-400/10 text-emerald-300' : 'border-zinc-800 text-zinc-500'}`}
                  >
                    <Plus size={10} className="inline mr-1" /> Positive
                  </button>
                  <button
                    onClick={() => setPointPolarity(0)}
                    className={`flex-1 py-1.5 text-[10px] tracking-wider uppercase border ${pointPolarity === 0 ? 'border-red-400/50 bg-red-400/10 text-red-300' : 'border-zinc-800 text-zinc-500'}`}
                  >
                    <Minus size={10} className="inline mr-1" /> Negative
                  </button>
                </div>
                <div className="text-[10px] text-zinc-600 mt-2">
                  {exemplarBoxes.length} box{exemplarBoxes.length === 1 ? '' : 'es'} drawn
                </div>
              </div>
            )}

            {promptType === 'points' && (
              <div className="space-y-2 text-xs">
                <p className="text-zinc-500 leading-relaxed">
                  Click on the image. Positive includes, negative excludes. Refine until the mask is right.
                </p>
                <div className="flex gap-1">
                  <button
                    onClick={() => setPointPolarity(1)}
                    className={`flex-1 py-1.5 text-[10px] tracking-wider uppercase border ${pointPolarity === 1 ? 'border-emerald-400/50 bg-emerald-400/10 text-emerald-300' : 'border-zinc-800 text-zinc-500'}`}
                  >
                    <Plus size={10} className="inline mr-1" /> Include
                  </button>
                  <button
                    onClick={() => setPointPolarity(0)}
                    className={`flex-1 py-1.5 text-[10px] tracking-wider uppercase border ${pointPolarity === 0 ? 'border-red-400/50 bg-red-400/10 text-red-300' : 'border-zinc-800 text-zinc-500'}`}
                  >
                    <Minus size={10} className="inline mr-1" /> Exclude
                  </button>
                </div>
                <div className="text-[10px] text-zinc-600 mt-2">
                  {points.filter(p => p.label === 1).length} positive · {points.filter(p => p.label === 0).length} negative
                </div>
              </div>
            )}

            <div className="flex gap-1 mt-3">
              <button
                onClick={mode === 'video' ? runVideoSegment : runImageSegment}
                disabled={loading || !health}
                className="flex-1 py-2 text-[11px] tracking-[0.2em] uppercase bg-yellow-300 text-zinc-950 hover:bg-yellow-200 disabled:bg-zinc-800 disabled:text-zinc-600 transition-colors font-medium flex items-center justify-center gap-1.5"
              >
                {loading ? <Loader2 size={12} className="animate-spin" /> : <ChevronRight size={12} />}
                Segment
              </button>
              <button
                onClick={clearPrompts}
                className="px-3 py-2 border border-zinc-800 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700"
                title="Clear prompts"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto">
            <div className="px-4 py-3 border-b border-zinc-900 flex items-center justify-between">
              <div className="text-[10px] tracking-[0.25em] uppercase text-zinc-700">Instances</div>
              <div className="text-[10px] text-zinc-500 tabular-nums">{displayedInstances.length}</div>
            </div>
            <div className="divide-y divide-zinc-900">
              {displayedInstances.map((inst, i) => {
                const color = PALETTE[i % PALETTE.length];
                return (
                  <div
                    key={inst.id + '-' + i}
                    onMouseEnter={() => setHoveredInst(i)}
                    onMouseLeave={() => setHoveredInst(null)}
                    className="px-4 py-2.5 hover:bg-zinc-900/50 cursor-pointer flex items-center gap-2"
                  >
                    <div className="w-2 h-8" style={{ backgroundColor: color }} />
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] tracking-wider uppercase text-zinc-300">#{inst.id}</div>
                      <div className="text-[10px] text-zinc-600 tabular-nums">
                        score {inst.score.toFixed(3)} · {(inst.area / 1000).toFixed(1)}k px
                      </div>
                    </div>
                  </div>
                );
              })}
              {displayedInstances.length === 0 && (
                <div className="px-4 py-8 text-center text-[10px] tracking-wider uppercase text-zinc-700">
                  No results yet
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      <footer className="border-t border-zinc-900 px-6 py-2 text-[10px] tracking-[0.2em] uppercase text-zinc-700 flex justify-between">
        <span>HMG Editor · Promptable Concept Segmentation</span>
        <span>{mode} · {promptType}</span>
      </footer>
    </div>
  );
}

function UploadDrop({ onUpload, accept, label, sub }: any) {
  return (
    <div className="flex-1 flex items-center justify-center p-12">
      <label className="border-2 border-dashed border-zinc-800 hover:border-yellow-300/40 px-12 py-16 cursor-pointer transition-colors text-center group">
        <Upload className="mx-auto text-zinc-700 group-hover:text-yellow-300/70 mb-3" size={32} strokeWidth={1.2} />
        <div className="text-sm tracking-wider uppercase text-zinc-400 mb-1">{label}</div>
        <div className="text-[10px] tracking-wider uppercase text-zinc-700">{sub}</div>
        <input type="file" accept={accept} className="hidden" onChange={onUpload} />
      </label>
    </div>
  );
}

function Overlay({ imgRef, imageDims, instances, hoveredInst, exemplarBoxes, drawing, points }: any) {
  const [rect, setRect] = useState<{ width: number; height: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const update = () => {
      if (imgRef.current) {
        const r = imgRef.current.getBoundingClientRect();
        setRect({ width: r.width, height: r.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    if (imgRef.current) ro.observe(imgRef.current);
    return () => ro.disconnect();
  }, [imgRef, imageDims]);

  // Render colored mask fills onto canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !rect || !imageDims.w) return;

    // Use device pixel ratio for crisp output
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    if (!instances.length) return;

    // Draw each mask in its color
    instances.forEach((inst: Instance, i: number) => {
      const color = PALETTE[i % PALETTE.length];
      const isHovered = hoveredInst === i;
      const opacity = isHovered ? 0.65 : 0.45;

      const img = new window.Image();
      img.onload = () => {
        // Offscreen canvas to colorize the white mask
        const off = document.createElement('canvas');
        off.width = img.width;
        off.height = img.height;
        const offCtx = off.getContext('2d');
        if (!offCtx) return;

        // 1. Draw the white mask
        offCtx.drawImage(img, 0, 0);
        // 2. Tint it: 'source-in' keeps only the existing alpha and fills with color
        offCtx.globalCompositeOperation = 'source-in';
        offCtx.fillStyle = color;
        offCtx.fillRect(0, 0, off.width, off.height);

        // 3. Composite onto main canvas at the right opacity
        ctx.globalAlpha = opacity;
        ctx.drawImage(off, 0, 0, rect.width, rect.height);
        ctx.globalAlpha = 1;
      };
      img.src = inst.mask_png;
    });
  }, [instances, hoveredInst, rect, imageDims]);

  if (!rect || !imageDims.w) return null;
  const sx = rect.width / imageDims.w;
  const sy = rect.height / imageDims.h;

  return (
    <div className="absolute inset-0 pointer-events-none" style={{ width: rect.width, height: rect.height }}>
      {/* Canvas-rendered colored mask fills */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0"
      />
      <svg className="absolute inset-0" width={rect.width} height={rect.height}>
        {instances.map((inst: Instance, i: number) => {
          const [x1, y1, x2, y2] = inst.bbox;
          const color = PALETTE[i % PALETTE.length];
          return (
            <g key={i}>
              <rect
                x={x1 * sx} y={y1 * sy}
                width={(x2 - x1) * sx} height={(y2 - y1) * sy}
                fill="none" stroke={color}
                strokeWidth={hoveredInst === i ? 2 : 1}
                strokeDasharray="2 3"
                opacity={hoveredInst === i ? 1 : 0.7}
              />
              <text
                x={x1 * sx + 4} y={y1 * sy - 4}
                fill={color}
                fontSize="10"
                fontFamily="monospace"
                style={{ textTransform: 'uppercase', letterSpacing: '0.1em' }}
              >
                #{inst.id}
              </text>
            </g>
          );
        })}
        {exemplarBoxes.map((b: ExBox, i: number) => (
          <rect
            key={'ex-' + i}
            x={Math.min(b.x1, b.x2) * sx}
            y={Math.min(b.y1, b.y2) * sy}
            width={Math.abs(b.x2 - b.x1) * sx}
            height={Math.abs(b.y2 - b.y1) * sy}
            fill={b.positive ? 'rgba(52,211,153,0.1)' : 'rgba(248,113,113,0.1)'}
            stroke={b.positive ? '#34D399' : '#F87171'}
            strokeWidth={1.5}
          />
        ))}
        {drawing && (
          <rect
            x={Math.min(drawing.x1, drawing.x2) * sx}
            y={Math.min(drawing.y1, drawing.y2) * sy}
            width={Math.abs(drawing.x2 - drawing.x1) * sx}
            height={Math.abs(drawing.y2 - drawing.y1) * sy}
            fill="rgba(253,224,71,0.1)"
            stroke="#FDE047"
            strokeWidth={1.5}
            strokeDasharray="3 3"
          />
        )}
        {points.map((p: Pt, i: number) => (
          <g key={'pt-' + i}>
            <circle cx={p.x * sx} cy={p.y * sy} r={6}
                    fill={p.label === 1 ? '#34D399' : '#F87171'}
                    stroke="#000" strokeWidth={1.5} />
            <circle cx={p.x * sx} cy={p.y * sy} r={2} fill="#000" />
          </g>
        ))}
      </svg>
    </div>
  );
}
