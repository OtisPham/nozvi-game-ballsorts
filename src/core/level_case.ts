import { BoardState, EngineCore, Level, MoveStep } from './engine';
import { Solver } from './solver';

export interface BoardCheck {
  status: 'solved' | 'no_moves' | 'inconclusive';
  moves: MoveStep[];
  nodes: number;
}

export function winsOnReplay(level: Level, start: BoardState, moves: MoveStep[]): boolean {
  const board = start.duplicate();
  for (const move of moves) {
    if (!EngineCore.applyMove(board, level, move.src, move.j, move.dst)) return false;
  }
  return EngineCore.isWin(board, level);
}

export function checkBoard(level: Level, board: BoardState): BoardCheck {
  if (!EngineCore.isWin(board, level) && !EngineCore.hasAnyMove(board)) {
    return { status: 'no_moves', moves: [], nodes: 0 };
  }
  const result = Solver.solveState(board, level, 12000);
  if (result.solved && winsOnReplay(level, board, result.moves)) {
    return { status: 'solved', moves: result.moves, nodes: result.nodes };
  }
  return { status: 'inconclusive', moves: [], nodes: result.nodes };
}

export function describeCheck(check: BoardCheck): string {
  if (check.status === 'solved') return `Verified win in ${check.moves.length} moves`;
  if (check.status === 'no_moves') return 'Unfinished board with no legal transfers';
  return `Inconclusive after ${check.nodes} search nodes`;
}

