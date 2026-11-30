import { useState, type ChangeEvent } from 'react';
import { Camera, Upload, X } from 'lucide-react';
import { apiFetch, formatINR, type EnrichedProduct } from '../lib/api.ts';
import { SafeImage } from './SafeImage.tsx';

interface VisualSearchModalProps {
  open: boolean;
  products: EnrichedProduct[];
  onClose: () => void;
  onSelectProduct: (product: EnrichedProduct) => void;
}

interface VisualSearchResult {
  detectedStyle: string;
  matches: Array<{ productId: string; similarityReason: string; matchScore: number }>;
}

export function VisualSearchModal({
  open,
  products,
  onClose,
  onSelectProduct,
}: VisualSearchModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VisualSearchResult | null>(null);

  if (!open) return null;

  const runSearch = async (payload: { imageBase64?: string; mimeType?: string; sampleProductId?: string }) => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const data = await apiFetch<VisualSearchResult>('/api/ai/visual-search', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Visual search failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please upload a JPEG, PNG, or WebP photo.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('File is larger than the 5 MB safety limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setPreviewUrl(dataUrl);
      const base64 = dataUrl.split(',')[1];
      if (base64) {
        runSearch({ imageBase64: base64, mimeType: file.type });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSampleSearch = (sampleProduct: EnrichedProduct) => {
    setPreviewUrl(sampleProduct.image);
    runSearch({ sampleProductId: sampleProduct.id });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="visual-search-heading"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14120F]/60 backdrop-blur-xs"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[20px] bg-[#FAF7F2] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
          <div>
            <p className="text-xs font-medium text-[#8A5300] dark:text-[#F2A93B]">
              Multimodal Vision · Verified catalog match
            </p>
            <h2 id="visual-search-heading" className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
              Visual Search
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close visual search"
            className="p-2 rounded-xl hover:bg-[#1C1B18]/8 dark:hover:bg-[#F5F2EB]/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5">
          <label className="flex flex-col items-center justify-center gap-2 p-7 rounded-2xl border-2 border-dashed border-[#1C1B18]/20 dark:border-[#F5F2EB]/20 bg-[#FFFFFF] dark:bg-[#14120F] cursor-pointer hover:border-[#1F4D3A] transition-colors">
            <Upload className="w-6 h-6 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
            <span className="text-sm font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
              Upload a photo or screenshot (JPEG, PNG, WebP · max 5 MB)
            </span>
            <span className="text-xs text-[#6B675F] dark:text-[#A7A094]">
              Images are checked for type/size and never stored permanently.
            </span>
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFileChange} className="sr-only" />
          </label>

          {/* Instant test photos */}
          <div className="mt-4">
            <p className="text-xs text-[#6B675F] dark:text-[#A7A094] flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Or try matching a sample photo immediately:</span>
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {products.slice(0, 3).map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => handleSampleSearch(sample)}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#FFFFFF] dark:bg-[#24201A] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/12 hover:border-[#1F4D3A] cursor-pointer"
                >
                  <span>Test with {sample.category} photo</span>
                </button>
              ))}
            </div>
          </div>

          {previewUrl && (
            <div className="mt-5 flex items-center gap-4 p-3 rounded-2xl bg-[#FFFFFF] dark:bg-[#24201A] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
              <img src={previewUrl} alt="Uploaded query preview" className="w-20 h-16 object-cover rounded-xl" />
              <div className="text-xs">
                <p className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
                  {loading ? 'Analysing shape, material & tone…' : result?.detectedStyle || 'Ready'}
                </p>
                {loading && <p className="text-[#6B675F] dark:text-[#A7A094] mt-0.5">Comparing against verified catalog…</p>}
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="mt-4 text-xs font-medium text-[#B83B24] dark:text-[#F59D8C]">
              {error}
            </p>
          )}

          {result && (
            <div className="mt-5 space-y-3">
              <p className="text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4]">
                Closest verified matches (AI-generated):
              </p>
              {result.matches.map((m) => {
                const prod = products.find((p) => p.id === m.productId);
                if (!prod) return null;
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => {
                      onSelectProduct(prod);
                      onClose();
                    }}
                    className="w-full text-left p-3.5 rounded-2xl bg-[#FFFFFF] dark:bg-[#24201A] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 hover:border-[#1F4D3A] flex items-center gap-4 cursor-pointer"
                  >
                    <div className="w-20 aspect-[4/3] rounded-xl overflow-hidden shrink-0">
                      <SafeImage src={prod.image} alt={prod.title} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-editorial text-base text-[#1C1B18] dark:text-[#F5F2EB] truncate">
                          {prod.title}
                        </span>
                        <span className="text-xs font-semibold tabular-nums text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0">
                          {Math.round(m.matchScore)}% match
                        </span>
                      </div>
                      <p className="text-xs text-[#6B675F] dark:text-[#A7A094] mt-0.5">{m.similarityReason}</p>
                      <p className="text-xs font-semibold tabular-nums mt-1">{formatINR(prod.price)}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
