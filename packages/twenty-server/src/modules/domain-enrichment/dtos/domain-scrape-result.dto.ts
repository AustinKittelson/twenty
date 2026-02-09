import { Field, Int, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class DomainScrapeResultDTO {
  @Field()
  companyId: string;

  @Field()
  domain: string;

  @Field()
  isActive: boolean;

  @Field(() => Int, { nullable: true })
  httpStatus: number | null;

  @Field({ nullable: true })
  finalUrl: string | null;

  @Field({ nullable: true })
  pageTitle: string | null;

  @Field({ nullable: true })
  parentDomainDetected: string | null;

  @Field()
  domainStatus: string;

  @Field({ nullable: true })
  error: string | null;
}

@ObjectType()
export class BulkDomainScrapeResultDTO {
  @Field(() => Int)
  totalCompanies: number;

  @Field(() => Int)
  queued: number;

  @Field()
  message: string;
}
