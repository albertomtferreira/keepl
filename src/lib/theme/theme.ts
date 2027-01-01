export type Theme = "light" | "dark" | "system";
export const themeKey = "keepl:theme";

/** Runs before first paint so the page never flashes the wrong theme. */
export const themeScript = `(function(){var t=null;try{t=localStorage.getItem("${themeKey}")}catch(e){}var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)})()`;
