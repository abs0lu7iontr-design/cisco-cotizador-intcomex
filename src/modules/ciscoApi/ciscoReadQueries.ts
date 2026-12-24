export const CISCO_ESTIMATE_QUERY = `
    query GetEstimate($estimateId: String!, $priceListCode: String) {
      getEstimate(
        input: {
          uuid: ""
          createdDateTime: ""
          estimateReference: {
            id: $estimateId
            priceList: { code: $priceListCode }
          }
        }
      ) {
        messages {
          code
          description
        }
        uuid
        id
        name
        estimateStatus
        metaData {
          createdOn
          lastUpdatedAt
        }
        expirationDate
        priceList {
          id
          code
          description
          currencies
        }
        lines {
          line {
            configurationLineReference {
              lineId
              parentLineId
              magicKey
            }
            item {
              sku
              description
              leadTime {
                measurement
                unitOfMeasure
              }
            }
            quantity {
              measurement
              unitOfMeasure
            }
            financialDetails {
              unitListPrice {
                amount
                currency
              }
              discounts {
                rate {
                  measurement
                  unitOfMeasure
                }
              }
              unitNetPrice {
                amount
                currency
              }
              extendedNetPrice {
                amount
                currency
              }
            }
          }
        }
      }
    }
  `;

export const CISCO_ORDER_QUERY = `
    query GetOrderDetails($orderNumber: String!) {
      getOrderDetails(input: { orderNumber: $orderNumber }) {
        orderNumber
        orderStatus
        orderDate
        customerPoNumber
        estimatedShipDate
        actualShipDate
        carrier
        trackingNumber
        trackingUrl
        lines {
          lineNumber
          item {
            sku
            description
          }
          quantity
          fulfillment {
            carrier
            trackingNumber
            trackingUrl
            shipmentStatus
            estimatedShipDate
            actualShipDate
            serialNumbers
          }
        }
        messages {
          code
          description
          message
          type
        }
      }
    }
  `;
