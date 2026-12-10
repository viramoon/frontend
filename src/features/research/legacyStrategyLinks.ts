export const legacyStrategies = {
  momentum: { id: 'example.equity-momentum', version: '1.0.0' },
  topFive: { id: 'example.equity-top-five', version: '1.0.0' },
  factorMomentum: { id: 'research.factor-momentum', version: '1.0.0' },
};

export function replayStrategyId(id: string | undefined) {
  return id === 'example' ? legacyStrategies.momentum.id : id;
}

export function isLegacyStrategyLink(id: string, version: string | null) {
  return Object.values(legacyStrategies).some(
    (strategy) =>
      strategy.id === replayStrategyId(id) &&
      (version === null || strategy.version === version),
  );
}
