import React, { useState } from 'react';
import { Camera, Check, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { PantryCategory, PantryItem } from '../types';

export interface PantrySectionProps {
  pantry: PantryItem[];
  onAddPantryItem: (item: Omit<PantryItem, 'id'>) => Promise<void>;
  onDeletePantryItem: (id: string) => Promise<void>;
  onPhotoFridge: () => void;
  onComposeFromPantry: (selectedItems: PantryItem[]) => Promise<void>;
}

export const PantrySection: React.FC<PantrySectionProps> = ({
  pantry,
  onAddPantryItem,
  onDeletePantryItem,
  onPhotoFridge,
  onComposeFromPantry,
}) => {
  const [nameInput, setNameInput] = useState('');
  const [qtyInput, setQtyInput] = useState('');
  const [categoryInput, setCategoryInput] =
    useState<PantryCategory>('Alapanyag');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [formError, setFormError] = useState('');

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      setFormError('Add meg az alapanyag vagy készétel nevét.');
      return;
    }
    setFormError('');
    await onAddPantryItem({
      name: trimmedName,
      quantity: qtyInput.trim() || undefined,
      category: categoryInput,
    });
    setNameInput('');
    setQtyInput('');
  };

  const handleDelete = async (id: string) => {
    setSelectedIds((prev) => prev.filter((x) => x !== id));
    await onDeletePantryItem(id);
  };

  const handleComposeClick = async () => {
    const activeItems =
      selectedIds.length > 0
        ? pantry.filter((item) => selectedIds.includes(item.id))
        : pantry;
    await onComposeFromPantry(activeItems);
  };

  const readyMeals = pantry.filter((p) => p.category === 'Készétel');
  const ingredients = pantry.filter((p) => p.category === 'Alapanyag');

  const renderGroup = (title: string, items: PantryItem[], accentClass: string) => (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className={`font-semibold ${accentClass}`}>{title}</span>
        <span className="font-mono text-[11px] text-[#8b949e] tabular-nums">
          {items.length} tétel
        </span>
      </div>
      {items.length === 0 ? (
        <p className="rounded-xl border border-[#30363d] bg-[#0d1117] px-3 py-2.5 text-xs text-[#6e7681]">
          Nincs felvett {title.toLowerCase()}.
        </p>
      ) : (
        <div className="space-y-1.5">
          {items.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            return (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 transition-colors ${
                  isSelected
                    ? 'border-[#58a6ff]/60 bg-[#58a6ff]/10'
                    : 'border-[#30363d] bg-[#0d1117]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSelect(item.id)}
                  aria-pressed={isSelected}
                  className="flex min-h-[38px] min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                >
                  <span
                    className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border ${
                      isSelected
                        ? 'border-[#58a6ff] bg-[#58a6ff] text-[#0d1117]'
                        : 'border-[#30363d] bg-[#161b22]'
                    }`}
                    aria-hidden="true"
                  >
                    {isSelected && <Check className="h-3 w-3 stroke-[2.5]" />}
                  </span>
                  <div className="min-w-0">
                    <span className="block truncate text-xs sm:text-[13px] font-medium text-[#e6edf3]">
                      {item.name}
                    </span>
                    {item.quantity && (
                      <span className="block font-mono text-[11px] text-[#8b949e] tabular-nums">
                        {item.quantity}
                      </span>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleDelete(item.id)}
                  aria-label={`${item.name} törlése`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#8b949e] hover:bg-[#21262d] hover:text-[#f85149] transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <section
      aria-label="Hűtő és készételek készlet"
      className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-semibold text-[#e6edf3] truncate">
            🧊 Hűtő & Készételek
          </h2>
          <p className="text-xs text-[#8b949e]">
            Jelölj ki tételeket vagy generálj a teljes otthoni készletből
          </p>
        </div>

        <button
          type="button"
          onClick={onPhotoFridge}
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[#30363d] bg-[#0d1117] px-3 text-xs font-semibold text-[#58a6ff] hover:border-[#58a6ff] transition-colors whitespace-nowrap cursor-pointer"
        >
          <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>📷 Hűtő fotózása</span>
        </button>
      </div>

      {/* Add Pantry Item Form */}
      <form onSubmit={handleAdd} className="mt-3.5 space-y-2">
        <div className="flex items-center gap-2">
          <div
            className="flex shrink-0 rounded-xl border border-[#30363d] bg-[#0d1117] p-1"
            role="group"
            aria-label="Tétel kategória"
          >
            {(['Alapanyag', 'Készétel'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryInput(cat)}
                className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  categoryInput === cat
                    ? 'bg-[#21262d] text-[#e6edf3]'
                    : 'text-[#8b949e] hover:text-[#e6edf3]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <label htmlFor="pantry-qty-input" className="sr-only">
            Mennyiség (opcionális)
          </label>
          <input
            id="pantry-qty-input"
            type="text"
            value={qtyInput}
            onChange={(e) => setQtyInput(e.target.value)}
            placeholder="Menny. (pl. 300 g)"
            className="h-10 min-w-0 flex-1 rounded-xl border border-[#30363d] bg-[#0d1117] px-3 text-xs text-[#e6edf3] placeholder:text-[#6e7681] focus:border-[#58a6ff] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="pantry-name-input" className="sr-only">
            Alapanyag vagy készétel neve
          </label>
          <input
            id="pantry-name-input"
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder={
              categoryInput === 'Készétel'
                ? 'Új készétel (pl. bolognai, rántott hús)...'
                : 'Új alapanyag (pl. csirkemell, tojás, zabpehely)...'
            }
            className="h-10 min-w-0 flex-1 rounded-xl border border-[#30363d] bg-[#0d1117] px-3 text-xs sm:text-sm text-[#e6edf3] placeholder:text-[#6e7681] focus:border-[#58a6ff] focus:outline-none"
          />
          <button
            type="submit"
            className="flex h-10 shrink-0 items-center gap-1 rounded-xl border border-[#30363d] bg-[#21262d] px-3 text-xs font-semibold text-[#e6edf3] hover:border-[#58a6ff] hover:text-[#58a6ff] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Felvétel</span>
          </button>
        </div>
        {formError && (
          <p className="text-xs text-[#f85149]" role="alert">
            {formError}
          </p>
        )}
      </form>

      {/* Two Categories Grid */}
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        {renderGroup('Készétel', readyMeals, 'text-[#3fb950]')}
        {renderGroup('Alapanyag', ingredients, 'text-[#58a6ff]')}
      </div>

      {/* AI Meal Composition CTA */}
      <button
        type="button"
        disabled={pantry.length === 0}
        onClick={handleComposeClick}
        className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#58a6ff]/45 bg-[#58a6ff]/15 px-4 text-xs sm:text-sm font-semibold text-[#58a6ff] hover:bg-[#58a6ff] hover:text-[#0d1117] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
      >
        <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          ✨ Étel összeállítása a meglévőkből
          {selectedIds.length > 0 ? ` (${selectedIds.length} kijelölt)` : ''}
        </span>
      </button>
    </section>
  );
};
