'use client';
/**
 * Navigation helpers on top of the Next.js App Router.
 * They keep the small API the screens use (Link, NavLink, Navigate, useNavigate,
 * useLocation, useSearchParams), so a screen never needs to know which router runs it.
 */
import NextLink from 'next/link';
import { usePathname, useRouter, useSearchParams as useNextSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo } from 'react';

export function Link({ to, href, replace, ...rest }) {
  return <NextLink href={to ?? href} replace={replace} {...rest} />;
}

/** True when `to` is the current page. "/" and `end` links match only exactly. */
export function matches(pathname, to, end) {
  const base = to.split('?')[0].replace(/\/$/, '') || '/';
  if (end || base === '/') return pathname === base;
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function NavLink({ to, end, className, children, ...rest }) {
  const isActive = matches(usePathname(), to, end);
  return (
    <NextLink href={to} aria-current={isActive ? 'page' : undefined} className={typeof className === 'function' ? className({ isActive }) : className} {...rest}>
      {typeof children === 'function' ? children({ isActive }) : children}
    </NextLink>
  );
}

export function useNavigate() {
  const router = useRouter();
  return useCallback((to, opts = {}) => {
    if (typeof to === 'number') return to < 0 ? router.back() : router.forward();
    return opts.replace ? router.replace(to, { scroll: false }) : router.push(to, { scroll: !to.startsWith('?') });
  }, [router]);
}

export function Navigate({ to, replace = true }) {
  const navigate = useNavigate();
  useEffect(() => { navigate(to, { replace }); }, [navigate, to, replace]);
  return null;
}

export function useLocation() {
  const pathname = usePathname();
  const params = useNextSearchParams();
  const qs = params.toString();
  return { pathname, search: qs ? `?${qs}` : '' };
}

/** [params, setParams] — setParams takes an object, a URLSearchParams, a string or an updater. */
export function useSearchParams() {
  const router = useRouter();
  const pathname = usePathname();
  const current = useNextSearchParams();
  const params = useMemo(() => new URLSearchParams(current.toString()), [current]);
  const setParams = useCallback((next, opts = {}) => {
    const value = typeof next === 'function' ? next(new URLSearchParams(params)) : next;
    const qs = new URLSearchParams(value ?? {}).toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    if (opts.replace) router.replace(url, { scroll: false });
    else router.push(url, { scroll: false });
  }, [router, pathname, params]);
  return [params, setParams];
}
