/** Approved Sure Imports wordmark; 440:70 source ratio is never stretched. */
export default function AdminLogo() {
  return (
    <span className="block shrink-0" aria-label="Sure Imports" role="img">
      <img
        src="/brand/sureimports-logo-light.png"
        alt=""
        width={440}
        height={70}
        className="block h-auto w-[176px] object-contain dark:hidden"
      />
      <img
        src="/brand/sureimports-logo-dark.png"
        alt=""
        width={440}
        height={70}
        className="hidden h-auto w-[176px] object-contain dark:block"
      />
    </span>
  );
}
