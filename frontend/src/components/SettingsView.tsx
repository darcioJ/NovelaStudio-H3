import { AudioLines, Check, CircleHelp, KeyRound, LoaderCircle, ShieldCheck, Sparkles } from "lucide-react";

type SecretState = { configured: boolean; mascara: string | null };
type Props = {
  config: { gemini_api_key: SecretState; elevenlabs_api_key: SecretState; gemini_model: string } | null;
  geminiKey: string; elevenKey: string; onGeminiKeyChange: (value: string) => void; onElevenKeyChange: (value: string) => void;
  online: boolean; wsOnline: boolean; pendingCount: number; saving: boolean; onSave: () => void;
};

export default function SettingsView({ config, geminiKey, elevenKey, onGeminiKeyChange, onElevenKeyChange, online, wsOnline, pendingCount, saving, onSave }: Props) {
  return <main className="secondary-workspace">
    <div className="workspace-heading glass-heading"><div><p className="eyebrow">ACESSO E SEGURANÇA</p><h1>Configurações</h1></div><span className="library-count">Chaves sempre mascaradas</span></div>
    <section className="settings-page">
      <div className="panel-surface settings-form"><div className="panel-title-row"><div><span className="eyebrow">INTEGRAÇÕES</span><h2>Chaves de API</h2></div><KeyRound size={21} className="gold-icon" /></div>
        <p className="lede">As chaves ficam no armazenamento do backend. A interface mostra somente a máscara devolvida pela API.</p>
        <div className="secret-row"><div className="secret-icon"><Sparkles size={17} /></div><label><b>Gemini API</b><span>{config?.gemini_model || "gemini-helium"} · {config?.gemini_api_key.configured ? `Configurada ${config.gemini_api_key.mascara}` : "Não configurada"}</span></label><input type="password" autoComplete="new-password" value={geminiKey} onChange={(event) => onGeminiKeyChange(event.target.value)} placeholder="Nova chave Gemini" /></div>
        <div className="secret-row"><div className="secret-icon"><AudioLines size={17} /></div><label><b>ElevenLabs</b><span>{config?.elevenlabs_api_key.configured ? `Configurada ${config.elevenlabs_api_key.mascara}` : "Não configurada"}</span></label><input type="password" autoComplete="new-password" value={elevenKey} onChange={(event) => onElevenKeyChange(event.target.value)} placeholder="Nova chave ElevenLabs" /></div>
        <div className="settings-save-row"><span><ShieldCheck size={15} /> O valor salvo não é exibido novamente.</span><button className="button button-primary" onClick={onSave} disabled={saving}>{saving ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} Salvar chaves</button></div>
      </div>
      <div className="panel-surface runtime-card"><span className="eyebrow">MÁQUINA DE PRODUÇÃO</span><h3>Estado do estúdio</h3>
        <div className="runtime-status"><i className={online ? "online" : ""} /><div><b>ComfyUI</b><span>{online ? "Engine local respondendo" : "Sem conexão com o engine"}</span></div></div>
        <div className="runtime-status"><i className={wsOnline ? "online" : ""} /><div><b>Canal de fila</b><span>{wsOnline ? "Atualização ao vivo conectada" : "Reconectando automaticamente"}</span></div></div>
        <div className="runtime-status"><i className={pendingCount ? "busy" : "online"} /><div><b>Fila</b><span>{pendingCount ? `${pendingCount} trabalho(s) pendente(s)` : "Sem trabalhos ativos"}</span></div></div>
        <div className="colab-reminder"><CircleHelp size={17} /><span>Ao terminar no Colab, use <b>Desconectar e excluir ambiente de execução</b>.</span></div>
      </div>
    </section>
  </main>;
}
