import { gql } from '@apollo/client';

export const SCRAPE_COMPANY_DOMAIN = gql`
  mutation ScrapeCompanyDomain($companyId: UUID!) {
    scrapeCompanyDomain(companyId: $companyId) {
      companyId
      domain
      isActive
      httpStatus
      finalUrl
      pageTitle
      parentDomainDetected
      domainStatus
      error
    }
  }
`;

export const SCRAPE_COMPANY_DOMAINS = gql`
  mutation ScrapeCompanyDomains($companyIds: [UUID!]!) {
    scrapeCompanyDomains(companyIds: $companyIds) {
      totalCompanies
      queued
      message
    }
  }
`;
