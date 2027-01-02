type Count={eligible:number;missingForecast:number;pending:number;missingActual:number;scored:number;meanForecast:number|null;meanActual:number|null};
type ErrorCell=Count&{lead:number;role:"All"|"Goalkeeper"|"Defender"|"Midfielder"|"Forward";metric:"points"|"minutes";mae:number|null;bias:number|null};
type ChanceCell=Count&{lead:number;brier:number|null;bins:{scored:number;meanForecast:number|null;observedRate:number|null}[]};
type Pick={status:"scored"|"missing-forecast"|"missing-actual"|"pending";forecast:number|null;actual:number|null};
export type AccuracySummary={
  schema:1;season:string;asOf:number;evaluation:string;
  cohorts:{model:string;selector:string;metrics:ErrorCell[];cleanSheets:ChanceCell[]}[];
  rounds:({gw:number;status:"missed"}|{gw:number;status:"checked"|"pending";model:string;selector:string;cutoff:number;home:Pick;captain:Pick;defenders:Pick})[];
};
export function readAccuracySummary(season:string):Promise<AccuracySummary|null>;
