import type { RagService } from "./rag.service.js";

export interface RagEvalCase {
  id: string;
  question: string;
  expectedDocumentId?: string;
  expectedAnswerSubstrings?: string[];
  expectInsufficientEvidence: boolean;
}

export interface RagEvalCaseResult {
  id: string;
  passed: boolean;
  grounded: boolean;
  citedExpectedDocument: boolean;
  matchedSubstrings: boolean;
}

export interface RagEvalReport {
  totalCases: number;
  passedCases: number;
  passRate: number;
  citationAccuracy: number;
  refusalAccuracy: number;
  results: RagEvalCaseResult[];
}

export async function evaluateRagDataset(
  ragService: RagService,
  params: { organizationId: string; projectId: string; cases: RagEvalCase[] },
): Promise<RagEvalReport> {
  const results: RagEvalCaseResult[] = [];
  let expectedCitationCases = 0;
  let citationHits = 0;
  let expectedRefusalCases = 0;
  let refusalHits = 0;

  for (const testCase of params.cases) {
    const response = await ragService.answerQuestion({
      organizationId: params.organizationId,
      projectId: params.projectId,
      question: testCase.question,
      requestId: `eval_${testCase.id}`,
    });

    const citedExpectedDocument = testCase.expectedDocumentId
      ? response.citations.some((c) => c.documentId === testCase.expectedDocumentId)
      : true;

    const matchedSubstrings = testCase.expectedAnswerSubstrings
      ? testCase.expectedAnswerSubstrings.every((sub) =>
          response.answer.toLowerCase().includes(sub.toLowerCase()),
        )
      : true;

    let passed: boolean;
    if (testCase.expectInsufficientEvidence) {
      expectedRefusalCases += 1;
      const refused = !response.grounded && response.shouldEscalate;
      if (refused) refusalHits += 1;
      passed = refused;
    } else {
      expectedCitationCases += 1;
      if (citedExpectedDocument) citationHits += 1;
      passed = response.grounded && citedExpectedDocument && matchedSubstrings;
    }

    results.push({
      id: testCase.id,
      passed,
      grounded: response.grounded,
      citedExpectedDocument,
      matchedSubstrings,
    });
  }

  const totalCases = results.length;
  const passedCases = results.filter((r) => r.passed).length;

  return {
    totalCases,
    passedCases,
    passRate: totalCases === 0 ? 1 : passedCases / totalCases,
    citationAccuracy: expectedCitationCases === 0 ? 1 : citationHits / expectedCitationCases,
    refusalAccuracy: expectedRefusalCases === 0 ? 1 : refusalHits / expectedRefusalCases,
    results,
  };
}
