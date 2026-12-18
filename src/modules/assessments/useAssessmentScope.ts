import { useEffect, useState } from "react";
import { AssessmentService } from "./services/AssessmentService";
import type { AssessmentScope } from "./types";

export function useAssessmentScope() {
  const [scope, setScope] = useState<AssessmentScope | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    AssessmentService.scope()
      .then(data => { if (active) setScope(data); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Não foi possível carregar as avaliações."); });
    return () => { active = false; };
  }, []);
  return { scope, error };
}
