"use client";

import { useState, useEffect } from "react";
import ReportCard from "@/components/ReportCard";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { saveBlob } from "@/lib/download";
import type { ReportFormat } from "@/lib/report-filename";
import { MONTHS, MONTH_ITEMS } from "@/lib/months";

const MONTH_FILTER_ITEMS = { todos: "Todos", ...MONTH_ITEMS };

interface Report {
  id: number;
  dataCulto: string;
  diaDaSemana: string;
  pregador: string;
  totalPresentes: number;
  horario: string;
}

// The chosen year/month is kept for the browser tab's session, so coming back to
// this page shows the same period. Without a saved choice, show the current month.
const FILTER_STORAGE_KEY = "relatorios.filter";

interface Filter {
  year: string;
  month: string; // "1".."12" or "todos"
}

function currentFilter(): Filter {
  const now = new Date();
  return { year: String(now.getFullYear()), month: String(now.getMonth() + 1) };
}

function readSavedFilter(): Filter | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(FILTER_STORAGE_KEY) ?? "null");
    if (typeof saved?.year === "string" && typeof saved?.month === "string") return saved;
  } catch {
    // Storage blocked or corrupt: fall back to the current month.
  }
  return null;
}

function saveFilter(filter: Filter) {
  try {
    sessionStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(filter));
  } catch {
    // Not critical: the choice just won't be remembered.
  }
}

export default function RelatoriosPage() {
  const currentYear = new Date().getFullYear();
  // null until sessionStorage has been read on the client (it does not exist
  // during server rendering), so the first fetch already uses the right period.
  const [filter, setFilter] = useState<Filter | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [downloading, setDownloading] = useState(false);

  const years = Array.from({ length: 5 }, (_, i) => String(currentYear - i));
  if (filter && !years.includes(filter.year)) years.push(filter.year);

  useEffect(() => {
    setFilter(readSavedFilter() ?? currentFilter());
  }, []);

  function changeFilter(change: Partial<Filter>) {
    if (!filter) return;
    const next = { ...filter, ...change };
    setFilter(next);
    saveFilter(next);
  }

  useEffect(() => {
    if (!filter) return;
    let cancelled = false;
    setLoading(true);
    setSelectedIds(new Set());
    const params = new URLSearchParams({ year: filter.year });
    if (filter.month !== "todos") params.set("month", filter.month);
    fetch(`/api/relatorios?${params}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: Report[]) => !cancelled && setReports(data))
      .catch(() => !cancelled && toast.error("Erro ao carregar relatórios."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [filter]);

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selectedIds.size === reports.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(reports.map((r) => r.id)));
    }
  }

  async function handleDelete(id: number) {
    try {
      const res = await fetch(`/api/relatorios/${id}`, { method: "DELETE" });
      if (!res.ok) { toast.error("Erro ao excluir relatório."); return; }
      setReports((prev) => prev.filter((r) => r.id !== id));
      setSelectedIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
      toast.success("Relatório excluído.");
    } catch {
      toast.error("Erro ao excluir relatório.");
    }
  }

  /** DOCX files come in a ZIP; PDFs come as a single file, ready to print. */
  async function downloadMany(ids: number[], format: ReportFormat) {
    if (ids.length === 0) return;
    const type = format === "pdf" ? "pdf" : "zip";
    const errorMessage = `Erro ao gerar ${type.toUpperCase()}.`;
    setDownloading(true);
    try {
      const res = await fetch(`/api/relatorios/download-${type}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast.error(data?.error ?? errorMessage);
        return;
      }
      saveBlob(await res.blob(), `REFC-relatorios.${type}`);
    } catch {
      toast.error(errorMessage);
    } finally {
      setDownloading(false);
    }
  }

  const allSelected = reports.length > 0 && selectedIds.size === reports.length;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold">Histórico de Relatórios</h1>

      {/* Filters */}
      <div className="flex gap-3">
        <div className="flex-1 flex flex-col gap-1">
          <Label>Ano</Label>
          <Select value={filter?.year ?? ""} onValueChange={(v) => v && changeFilter({ year: v })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years.map((y) => (
                <SelectItem key={y} value={y}>{y}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex-1 flex flex-col gap-1">
          <Label>Mês</Label>
          <Select items={MONTH_FILTER_ITEMS} value={filter?.month ?? ""} onValueChange={(v) => v && changeFilter({ month: v })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              {MONTHS.map((m, i) => (
                <SelectItem key={i + 1} value={String(i + 1)}>{m}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* List */}
      {loading ? (
        <p className="text-center text-gray-400 py-8">Carregando...</p>
      ) : reports.length === 0 ? (
        <p className="text-center text-gray-400 py-8">
          Nenhum relatório encontrado para este período.
        </p>
      ) : (
        <>
          {/* Bulk actions */}
          <div className="flex items-center gap-3 flex-wrap">
            <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                className="w-4 h-4 accent-blue-600"
              />
              {allSelected ? "Desmarcar todos" : "Selecionar todos"}
            </label>
            <div className="flex flex-col gap-2 ml-auto">
              {[
                { label: "Baixar selecionados", ids: [...selectedIds] },
                { label: "Baixar todos", ids: reports.map((r) => r.id) },
              ].map(({ label, ids }) => (
                <div key={label} className="flex items-center justify-end gap-2">
                  <span className="text-sm">
                    {label} ({ids.length})
                  </span>
                  {(["pdf", "docx"] as const).map((format) => (
                    <Button
                      key={format}
                      size="sm"
                      variant="outline"
                      disabled={ids.length === 0 || downloading}
                      onClick={() => downloadMany(ids, format)}
                      aria-label={`${label} em ${format.toUpperCase()}`}
                    >
                      <Download className="w-4 h-4 mr-1" />
                      {format.toUpperCase()}
                    </Button>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {reports.map((r) => (
              <ReportCard
                key={r.id}
                id={r.id}
                dataCulto={r.dataCulto}
                diaDaSemana={r.diaDaSemana}
                pregador={r.pregador}
                totalPresentes={r.totalPresentes}
                horario={r.horario}
                selected={selectedIds.has(r.id)}
                onToggle={() => toggleSelect(r.id)}
                onDelete={() => handleDelete(r.id)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
