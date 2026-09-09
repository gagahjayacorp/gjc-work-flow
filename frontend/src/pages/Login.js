import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { apiErr } from "@/lib/api";
import { Warehouse } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login(email.trim(), password);
      nav("/");
    } catch (err) {
      toast.error(apiErr(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="hidden lg:block relative">
        <img src="https://images.unsplash.com/photo-1772300704502-410f0fbd43bb?crop=entropy&cs=srgb&fm=jpg&q=85&w=1200" alt="Gudang" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-primary/70" />
        <div className="relative z-10 p-12 flex flex-col justify-between h-full text-white">
          <div className="flex items-center gap-2">
            <img src="/gjc-logo.png?v=7" alt="GJC" className="h-20 w-20 object-contain" />
            <span className="font-head font-extrabold text-xl">GJC Work Flow</span>
          </div>
          <div>
            <h2 className="font-head text-4xl font-extrabold leading-tight tracking-tight">Monitoring pergerakan barang, tanpa ribet.</h2>
            <p className="mt-4 text-white/80 max-w-md">Gudang utama ke 5 cabang. Refill, serah terima, closing harian, dan barang terjual — semua terpantau real-time.</p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center p-6 lg:p-12 bg-white">
        <form onSubmit={submit} className="w-full max-w-sm" data-testid="login-form">
          <div className="lg:hidden flex flex-col items-center text-center mb-10">
            <img src="/gjc-logo.png?v=7" alt="GJC" className="h-32 w-32 object-contain" />
            <span className="font-head font-extrabold text-3xl mt-3 tracking-tight">GJC Work Flow</span>
          </div>
          <h1 className="font-head text-3xl font-extrabold tracking-tight text-center lg:text-left">Masuk</h1>

          <label className="text-sm font-medium mt-8 block">Email</label>
          <input data-testid="email-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required
            className="mt-1 mb-4 w-full h-11 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" placeholder="email@contoh.com" />

          <label className="text-sm font-medium">Password</label>
          <input data-testid="password-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
            className="mt-1 mb-6 w-full h-11 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" placeholder="••••••••" />

          <button data-testid="login-submit" disabled={loading}
            className="w-full h-11 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60">
            {loading ? "Memproses..." : "Masuk"}
          </button>
        </form>
      </div>
    </div>
  );
}
