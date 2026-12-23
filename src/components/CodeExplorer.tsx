import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderTree, Search } from 'lucide-react';
import { ALL_ANDROID_FILES, PROJECT_TREE_SUMMARY } from '../data/androidFiles';
import type { AndroidFile, AndroidFileCategory } from '../types/pos';
import { downloadSingleFile } from '../utils/exportZip';

interface CodeExplorerProps {
  selectedPath: string;
  onSelectPath: (path: string) => void;
  onDownloadZip: () => void;
}

const CATEGORIES: { id: 'all' | AndroidFileCategory; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'gradle', label: 'Gradle y CI' },
  { id: 'security', label: 'Seguridad' },
  { id: 'data', label: 'Datos' },
  { id: 'ui', label: 'Compose UI' },
];

export function CodeExplorer({
  selectedPath,
  onSelectPath,
  onDownloadZip,
}: CodeExplorerProps) {
  const [category, setCategory] = useState<'all' | AndroidFileCategory>('all');
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState(false);
  const [showTree, setShowTree] = useState(false);

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ALL_ANDROID_FILES.filter((f) => {
      if (category !== 'all' && f.category !== category) return false;
      if (!q) return true;
      return (
        f.path.toLowerCase().includes(q) ||
        f.summary.toLowerCase().includes(q) ||
        f.name.toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  const activeFile: AndroidFile = useMemo(() => {
    return (
      ALL_ANDROID_FILES.find((f) => f.path === selectedPath) ??
      filteredFiles[0] ??
      ALL_ANDROID_FILES[0]
    );
  }, [filteredFiles, selectedPath]);

  const lines = useMemo(() => activeFile.content.split('\n'), [activeFile]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(showTree ? PROJECT_TREE_SUMMARY : activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Código fuente Android y Firebase
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {ALL_ANDROID_FILES.length} archivos completos listos para compilar con{' '}
            <span className="font-mono text-slate-700">./gradlew assembleDebug</span> en GitHub
            Actions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowTree((prev) => !prev)}
            className={`px-3 py-2 text-xs font-medium rounded-lg border flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              showTree
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <FolderTree className="w-3.5 h-3.5" />
            {showTree ? 'Ver archivo' : 'Árbol de carpetas'}
          </button>

          <button
            onClick={onDownloadZip}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#0E7C5B] hover:bg-[#0B6549] text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar proyecto ZIP
          </button>
        </div>
      </div>

      {/* IDE Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-[310px_1fr] min-h-[620px]">
        {/* File sidebar */}
        <aside className="border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col max-h-[340px] lg:max-h-[720px]">
          <div className="p-3 border-b border-slate-100 space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar archivo o clase..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0E7C5B]"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCategory(c.id)}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    category === c.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto slim-scroll divide-y divide-slate-100">
            {filteredFiles.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">
                Sin coincidencias para &ldquo;{search}&rdquo;.
              </div>
            ) : (
              filteredFiles.map((file) => {
                const isActive = !showTree && activeFile.path === file.path;
                return (
                  <button
                    key={file.path}
                    onClick={() => {
                      setShowTree(false);
                      onSelectPath(file.path);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-start gap-2.5 ${
                      isActive ? 'bg-[#ECF7F3]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <FileCode2
                      className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                        isActive ? 'text-[#0E7C5B]' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <div
                        className={`text-xs font-medium truncate ${
                          isActive ? 'text-[#0E7C5B]' : 'text-slate-900'
                        }`}
                      >
                        {file.name}
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-400 truncate mt-0.5">
                        {file.path}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Code Viewer Pane */}
        <div className="flex flex-col min-w-0 bg-[#0F172A] text-slate-100">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-[#131C31]">
            <div className="min-w-0">
              <div className="font-mono text-xs font-medium text-slate-100 truncate">
                {showTree ? 'vozcaja-pos-android/ (estructura completa)' : activeFile.path}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                {showTree
                  ? 'Arquitectura modular lista para Android Studio y GitHub Actions'
                  : activeFile.summary}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleCopy}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copiado' : 'Copiar'}
              </button>

              {!showTree && (
                <button
                  onClick={() => downloadSingleFile(activeFile)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Archivo
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-auto slim-scroll p-4 max-h-[640px]">
            {showTree ? (
              <pre className="font-mono text-[12px] leading-6 text-emerald-200 whitespace-pre">
                {PROJECT_TREE_SUMMARY}
              </pre>
            ) : (
              <table className="w-full border-collapse font-mono text-[12px] leading-6">
                <tbody>
                  {lines.map((line, i) => (
                    <tr key={i} className="hover:bg-slate-800/45">
                      <td className="pr-4 text-right select-none text-slate-500 w-10 align-top tabular-nums">
                        {i + 1}
                      </td>
                      <td className="whitespace-pre text-slate-100">{line || ' '}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
