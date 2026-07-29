export type SingletonHolder<T> = {
  value?: T;
};

export function getOrCreateSingleton<T>(
  holder: SingletonHolder<T>,
  factory: () => T,
): T {
  if (holder.value !== undefined) {
    return holder.value;
  }

  const value = factory();
  holder.value = value;
  return value;
}
