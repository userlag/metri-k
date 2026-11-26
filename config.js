// Configuración del panel Metri-K.
// La clave "anon" es pública: sin iniciar sesión no permite leer ningún dato.
window.METRIK_CONFIG = {
  SUPABASE_URL: "https://nanncxwrcgwlxdjwypma.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5hbm5jeHdyY2d3bHhkand5cG1hIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0NDA4MjksImV4cCI6MjExMTAxNjgyOX0.ia66GMnA_K-Nf5MQkKufqkCO9Kc7XdgN5X5NW_RlG_A",
  REFRESCO_FLOTA_S: 10,      // cada cuántos segundos se actualiza la vista de flota
  REFRESCO_DETALLE_S: 5,    // igual al envío del Metri-K: se ve la oscilación en vivo
};
